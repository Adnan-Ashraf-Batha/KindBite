'use strict';
/**
 * "Report a problem": complaints from donors, NGOs and volunteers that admins review.
 * Names are copied into the row when the report is made, so it still reads correctly later.
 */
const db = require('../config/database');
const { nowSql } = require('../utils/time');
const { escapeLike } = require('../utils/validators');
const { KINDS } = require('../utils/adminLabels');

const MAX_OPEN_PER_PERSON = 5;

const COLS = `r.id, r.reporter_id, r.reporter_name, r.reporter_role, r.kind, r.body, r.donation_id, r.donation_label,
       r.about_user_id, r.about_name, r.about_role, r.status, r.investigating_by, r.investigating_by_name, r.investigating_at,
       r.resolved_by, r.resolved_by_name, r.resolved_at, r.outcome, r.resolution, r.created_at,
       (d.id IS NOT NULL AND d.withdrawn_at IS NULL) AS donation_exists`;
const FROM = ' FROM reports r LEFT JOIN donations d ON d.id = r.donation_id';

async function insert(r, conn) {
  const res = await db.run(
    `INSERT INTO reports (reporter_id, reporter_name, reporter_role, kind, body, donation_id, donation_label,
                          about_user_id, about_name, about_role, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
    [
      r.reporter.id, String(r.reporter.name).slice(0, 40), r.reporter.role, r.kind, r.body,
      r.donationId || null, r.donationLabel ? String(r.donationLabel).slice(0, 120) : null,
      r.about ? r.about.id : null, r.about ? String(r.about.name).slice(0, 40) : null, r.about ? r.about.role : null,
      nowSql(), nowSql(),
    ],
    conn
  );
  return Number(res.insertId);
}

async function openCountFor(userId, conn = null) {
  const rows = await db.query("SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND status <> 'resolved'", [userId], conn);
  return Number(rows[0].n);
}

/** One report, locked for the rest of the transaction. */
async function lockById(id, conn) {
  const rows = await db.query(`SELECT ${COLS}${FROM} WHERE r.id = ? FOR UPDATE`, [id], conn);
  return rows[0] || null;
}

async function findById(id, conn = null) {
  const rows = await db.query(`SELECT ${COLS}${FROM} WHERE r.id = ?`, [id], conn);
  return rows[0] || null;
}

/** open -> investigating. */
async function start({ id, admin }, conn) {
  const now = nowSql();
  const res = await db.run(
    "UPDATE reports SET status = 'investigating', investigating_by = ?, investigating_by_name = ?, investigating_at = ?, updated_at = ? WHERE id = ? AND status = 'open'",
    [admin.id, String(admin.name).slice(0, 40), now, now, id],
    conn
  );
  return res.affectedRows === 1;
}

async function addNote({ id, admin, note }, conn) {
  await db.run('INSERT INTO report_notes (report_id, admin_id, admin_name, note, created_at) VALUES (?, ?, ?, ?, ?)', [
    id,
    admin.id,
    String(admin.name).slice(0, 40),
    note,
    nowSql(),
  ], conn);
}

/** open or investigating -> resolved. */
async function resolve({ id, admin, outcome, resolution }, conn) {
  const now = nowSql();
  const res = await db.run(
    `UPDATE reports SET status = 'resolved', resolved_by = ?, resolved_by_name = ?, resolved_at = ?, outcome = ?, resolution = ?, updated_at = ?
      WHERE id = ? AND status <> 'resolved'`,
    [admin.id, String(admin.name).slice(0, 40), now, outcome, resolution, now, id],
    conn
  );
  return res.affectedRows === 1;
}

async function notesFor(ids) {
  const list = [...new Set((ids || []).map(Number).filter(Boolean))];
  const out = {};
  if (!list.length) return out;
  const rows = await db.query(
    `SELECT n.id, n.report_id, n.admin_id, n.admin_name, n.note, n.created_at FROM report_notes n WHERE n.report_id IN (${list.map(() => '?').join(', ')}) ORDER BY n.id ASC`,
    list
  );
  rows.forEach((n) => (out[n.report_id] = out[n.report_id] || []).push(n));
  return out;
}

/** Status counts for the filter chips (always over ALL reports, whatever is searched). */
async function counts() {
  const rows = await db.query('SELECT status, COUNT(*) AS n FROM reports GROUP BY status');
  const c = { all: 0, open: 0, investigating: 0, resolved: 0 };
  rows.forEach((r) => {
    c[r.status] = Number(r.n);
    c.all += Number(r.n);
  });
  c.unresolved = c.open + c.investigating;
  return c;
}

/** Newest first. status: open | investigating | resolved | unresolved | '' (all). */
async function listAdmin({ status = '', q = '', limit = 200 }) {
  let where = ' WHERE 1 = 1';
  const params = [];
  if (status === 'unresolved') where += " AND r.status <> 'resolved'";
  else if (status) {
    where += ' AND r.status = ?';
    params.push(status);
  }
  if (q) {
    const like = '%' + escapeLike(q.toLowerCase()) + '%';
    const kinds = Object.keys(KINDS).filter((k) => KINDS[k].toLowerCase().includes(q.toLowerCase()));
    where += " AND (LOWER(r.reporter_name) LIKE ? ESCAPE '!' OR LOWER(r.body) LIKE ? ESCAPE '!' OR LOWER(r.donation_label) LIKE ? ESCAPE '!' OR LOWER(r.about_name) LIKE ? ESCAPE '!'";
    params.push(like, like, like, like);
    if (kinds.length) {
      where += ` OR r.kind IN (${kinds.map(() => '?').join(', ')})`;
      params.push(...kinds);
    }
    where += ')';
  }
  return db.query(`SELECT ${COLS}${FROM}${where} ORDER BY r.id DESC LIMIT ${Number(limit)}`, params);
}

/** A person's own reports (the "Your reports" panel). */
async function listForReporter(userId, limit = 30) {
  return db.query(`SELECT ${COLS}${FROM} WHERE r.reporter_id = ? ORDER BY r.id DESC LIMIT ${Number(limit)}`, [userId]);
}

/** Reports per donation (the small "Reports" row in a donation's details). */
async function forDonations(ids) {
  const list = [...new Set((ids || []).map(Number).filter(Boolean))];
  const out = {};
  if (!list.length) return out;
  const rows = await db.query(
    `SELECT id, donation_id, status, kind FROM reports WHERE donation_id IN (${list.map(() => '?').join(', ')}) ORDER BY id ASC`,
    list
  );
  rows.forEach((r) => (out[r.donation_id] = out[r.donation_id] || []).push(r));
  return out;
}

/**
 * The donation a person wants to report, with what is needed to decide whether they may see it:
 * their own donations, plus the ones they can browse (NGOs see open listings, volunteers see open pickups).
 */
async function donationToReport(donationId, conn = null) {
  const rows = await db.query(
    `SELECT d.id, d.food, d.status, d.donor_id, d.ngo_id, d.volunteer_id, d.removed_at,
            du.name AS donor_name, du.deactivated_at AS donor_off,
            nu.name AS ngo_name, nu.status AS ngo_status, nu.deactivated_at AS ngo_off,
            vu.name AS volunteer_name
       FROM donations d
       JOIN users du ON du.id = d.donor_id
       LEFT JOIN users nu ON nu.id = d.ngo_id
       LEFT JOIN users vu ON vu.id = d.volunteer_id
      WHERE d.id = ? AND d.withdrawn_at IS NULL`,
    [donationId],
    conn
  );
  return rows[0] || null;
}

module.exports = {
  MAX_OPEN_PER_PERSON,
  insert,
  openCountFor,
  lockById,
  findById,
  start,
  addNote,
  resolve,
  notesFor,
  counts,
  listAdmin,
  listForReporter,
  forDonations,
  donationToReport,
};
