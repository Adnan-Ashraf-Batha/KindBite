'use strict';
/**
 * Read-only SQL for the admin dashboard lists. (Changes to data live in the model of the table they change.)
 * `LIKE` searches always go through escapeLike so a "%" or "_" typed in a search box is plain text.
 */
const db = require('../config/database');
const { escapeLike } = require('../utils/validators');

/** What the dashboard calls an account's status: a switched-off account is "deactivated", whatever else it is. */
const DISPLAY = "(CASE WHEN u.deactivated_at IS NOT NULL THEN 'deactivated' WHEN u.role = 'ngo' THEN u.status ELSE 'active' END)";

const USER_SELECT = `SELECT u.id, u.username, u.name, u.role, u.status, u.phone, u.address_line, u.area, u.city, u.pin_code, u.created_at,
       ${DISPLAY} AS display_status,
       u.verified_by, ava.name AS verified_by_name, u.verified_at, u.verification_note,
       u.rejected_by, arj.name AS rejected_by_name, u.rejected_at, u.rejection_reason,
       u.suspended_by, asu.name AS suspended_by_name, u.suspended_at, u.suspension_reason,
       u.deactivated_by, ade.name AS deactivated_by_name, u.deactivated_at, u.deactivation_reason,
       (SELECT COUNT(*) FROM donations x
         WHERE x.withdrawn_at IS NULL AND x.removed_at IS NULL AND x.status <> 'delivered'
           AND (x.donor_id = u.id OR x.ngo_id = u.id OR x.volunteer_id = u.id)) AS open_n
  FROM users u
  LEFT JOIN users ava ON ava.id = u.verified_by
  LEFT JOIN users arj ON arj.id = u.rejected_by
  LEFT JOIN users asu ON asu.id = u.suspended_by
  LEFT JOIN users ade ON ade.id = u.deactivated_by`;

/** Accounts for the Users and NGOs lists. */
async function userRows({ role = '', status = '', q = '', limit = 300, ngoSearch = false }) {
  let where = ' WHERE 1 = 1';
  const params = [];
  if (role) {
    where += ' AND u.role = ?';
    params.push(role);
  }
  if (status === 'active') where += ` AND ${DISPLAY} IN ('active', 'verified')`;
  else if (status) {
    where += ` AND ${DISPLAY} = ?`;
    params.push(status);
  }
  if (q) {
    const like = '%' + escapeLike(q.toLowerCase()) + '%';
    const fields = ngoSearch ? ['u.name', 'u.username', 'u.city', 'u.area', 'u.pin_code'] : ['u.name', 'u.username', 'u.phone'];
    where += ` AND (${fields.map((f) => `LOWER(${f}) LIKE ? ESCAPE '!'`).join(' OR ')})`;
    fields.forEach(() => params.push(like));
  }
  // NGOs: waiting applications first, so the row limit can never cut a pending one off.
  const order = ngoSearch ? `FIELD(${DISPLAY}, 'pending', 'suspended', 'rejected', 'verified', 'deactivated'), u.name ASC, u.id ASC` : 'u.name ASC, u.id ASC';
  return db.query(`${USER_SELECT}${where} ORDER BY ${order} LIMIT ${Number(limit)}`, params);
}

async function userRow(id, conn = null) {
  const rows = await db.query(`${USER_SELECT} WHERE u.id = ?`, [id], conn);
  return rows[0] || null;
}

async function userTotal() {
  return Number((await db.query('SELECT COUNT(*) AS n FROM users'))[0].n);
}

/** { role: n } over every account. */
async function countByRole() {
  const rows = await db.query('SELECT role, COUNT(*) AS n FROM users GROUP BY role');
  const out = { donor: 0, ngo: 0, volunteer: 0, admin: 0 };
  rows.forEach((r) => (out[r.role] = Number(r.n)));
  return out;
}

/** { pending, verified, rejected, suspended, deactivated } over NGOs (a switched-off NGO counts as deactivated only). */
async function ngoCountsByStatus() {
  const rows = await db.query(`SELECT ${DISPLAY} AS st, COUNT(*) AS n FROM users u WHERE u.role = 'ngo' GROUP BY st`);
  const out = { pending: 0, verified: 0, rejected: 0, suspended: 0, deactivated: 0 };
  rows.forEach((r) => (out[r.st] = Number(r.n)));
  return out;
}

async function deactivatedCount() {
  return Number((await db.query('SELECT COUNT(*) AS n FROM users WHERE deactivated_at IS NOT NULL'))[0].n);
}

/* ------------------------------------------------------------------ donations and deliveries */

const DONATION_SELECT = `SELECT d.id, d.donor_id, d.ngo_id, d.volunteer_id, d.food, d.portions, d.pickup_location, d.available_date, d.available_from, d.available_until,
       d.status, d.created_at, d.requested_at, d.assigned_at, d.delivered_at,
       d.removed_at, d.removed_by, d.removal_category, d.removal_reason, ra.name AS removed_by_name,
       du.name AS donor_name, du.phone AS donor_phone, du.deactivated_at AS donor_off,
       nu.name AS ngo_name, nu.status AS ngo_status, nu.deactivated_at AS ngo_off,
       nu.address_line AS ngo_address, nu.area AS ngo_area, nu.city AS ngo_city, nu.pin_code AS ngo_pin,
       vu.name AS volunteer_name, vu.phone AS volunteer_phone, vu.deactivated_at AS volunteer_off,
       (SELECT COUNT(*) FROM reports r WHERE r.donation_id = d.id AND r.status <> 'resolved') AS open_reports
  FROM donations d
  JOIN users du ON du.id = d.donor_id
  LEFT JOIN users nu ON nu.id = d.ngo_id
  LEFT JOIN users vu ON vu.id = d.volunteer_id
  LEFT JOIN users ra ON ra.id = d.removed_by`;

/** Donations for the Donations list. status: removed | active | available | requested | assigned | delivered | ''. */
async function donationRows({ status = '', q = '', limit = 300 }) {
  let where = ' WHERE d.withdrawn_at IS NULL';
  const params = [];
  if (status === 'removed') where += ' AND d.removed_at IS NOT NULL';
  else if (status === 'active') where += " AND d.removed_at IS NULL AND d.status <> 'delivered'";
  else if (status) {
    where += ' AND d.removed_at IS NULL AND d.status = ?';
    params.push(status);
  }
  if (q) {
    const like = '%' + escapeLike(q.toLowerCase()) + '%';
    const fields = ['d.food', 'du.name', 'nu.name', 'vu.name', 'd.pickup_location'];
    where += ` AND (${fields.map((f) => `LOWER(${f}) LIKE ? ESCAPE '!'`).join(' OR ')})`;
    fields.forEach(() => params.push(like));
  }
  return db.query(`${DONATION_SELECT}${where} ORDER BY d.id DESC LIMIT ${Number(limit)}`, params);
}

const IS_DELIVERY = "(d.status <> 'available' OR (d.removed_at IS NOT NULL AND d.ngo_id IS NOT NULL))";
const HAS_OPEN_REPORT = "EXISTS (SELECT 1 FROM reports o WHERE o.donation_id = d.id AND o.status <> 'resolved')";

/**
 * Deliveries (anything past "available", or removed after an NGO asked for it), newest first. Every delivery that is
 * still moving or has an open report is always included, however old; only old finished ones are limited.
 */
async function deliveryRows(finishedLimit = 1000) {
  const [open, finished] = await Promise.all([
    db.query(`${DONATION_SELECT} WHERE d.withdrawn_at IS NULL AND ${IS_DELIVERY} AND (d.status <> 'delivered' OR ${HAS_OPEN_REPORT})`),
    db.query(
      `${DONATION_SELECT} WHERE d.withdrawn_at IS NULL AND d.status = 'delivered' AND NOT ${HAS_OPEN_REPORT} ORDER BY d.id DESC LIMIT ${Number(finishedLimit)}`
    ),
  ]);
  return open.concat(finished).sort((a, b) => Number(b.id) - Number(a.id));
}

async function donationRow(id, conn = null) {
  const rows = await db.query(`${DONATION_SELECT} WHERE d.id = ? AND d.withdrawn_at IS NULL`, [id], conn);
  return rows[0] || null;
}

async function donationTotal() {
  return Number((await db.query('SELECT COUNT(*) AS n FROM donations WHERE withdrawn_at IS NULL'))[0].n);
}

/** { active, delivered } for the Overview tiles (removed listings are not counted). */
async function donationTileCounts() {
  const rows = await db.query(
    `SELECT COALESCE(SUM(CASE WHEN status <> 'delivered' THEN 1 ELSE 0 END), 0) AS active,
            COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered
       FROM donations WHERE withdrawn_at IS NULL AND removed_at IS NULL`
  );
  return { active: Number(rows[0].active), delivered: Number(rows[0].delivered) };
}

module.exports = {
  DISPLAY,
  userRows,
  userRow,
  userTotal,
  countByRole,
  ngoCountsByStatus,
  deactivatedCount,
  donationRows,
  deliveryRows,
  donationRow,
  donationTotal,
  donationTileCounts,
};
