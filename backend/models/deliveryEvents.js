'use strict';
/** What admins did to a delivery (unassigned a volunteer, cancelled it). Kept so the history is never lost. */
const db = require('../config/database');
const { nowSql } = require('../utils/time');

async function add({ donationId, act, admin, reason, ngoName = null, volunteerId = null, volunteerName = null }, conn = null) {
  await db.run(
    `INSERT INTO delivery_events (donation_id, act, admin_id, admin_name, reason, ngo_name, volunteer_id, volunteer_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [donationId, act, admin.id, String(admin.name).slice(0, 40), reason, ngoName, volunteerId, volunteerName, nowSql()],
    conn
  );
}

async function forDonations(ids) {
  const list = [...new Set((ids || []).map(Number).filter(Boolean))];
  const out = {};
  if (!list.length) return out;
  const rows = await db.query(
    `SELECT e.id, e.donation_id, e.act, e.admin_id, e.admin_name, e.reason, e.ngo_name, e.volunteer_id, e.volunteer_name, e.created_at
       FROM delivery_events e WHERE e.donation_id IN (${list.map(() => '?').join(', ')}) ORDER BY e.id ASC`,
    list
  );
  rows.forEach((r) => (out[r.donation_id] = out[r.donation_id] || []).push(r));
  return out;
}

module.exports = { add, forDonations };
