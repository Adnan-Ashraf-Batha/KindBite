'use strict';
/** Internal notes an admin adds to a donation. Only admins can read them. Notes are only ever added. */
const db = require('../config/database');
const { nowSql } = require('../utils/time');

async function add({ donationId, admin, note }, conn = null) {
  await db.run('INSERT INTO donation_notes (donation_id, admin_id, admin_name, note, created_at) VALUES (?, ?, ?, ?, ?)', [
    donationId,
    admin.id,
    String(admin.name).slice(0, 40),
    note,
    nowSql(),
  ], conn);
}

/** Notes for several donations at once: { donationId: [rows oldest first] }. */
async function forDonations(ids) {
  const list = [...new Set((ids || []).map(Number).filter(Boolean))];
  const out = {};
  if (!list.length) return out;
  const rows = await db.query(
    `SELECT n.id, n.donation_id, n.admin_id, n.admin_name, n.note, n.created_at FROM donation_notes n WHERE n.donation_id IN (${list.map(() => '?').join(', ')}) ORDER BY n.id ASC`,
    list
  );
  rows.forEach((r) => (out[r.donation_id] = out[r.donation_id] || []).push(r));
  return out;
}

module.exports = { add, forDonations };
