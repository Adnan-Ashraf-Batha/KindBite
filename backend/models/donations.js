'use strict';
/**
 * All SQL for donations.
 *
 * RACE-CONDITION SAFETY: every status change is ONE guarded UPDATE, for example
 *     UPDATE donations SET status = 'assigned', volunteer_id = ? WHERE id = ? AND status = 'requested' AND volunteer_id IS NULL
 * If two volunteers press "Accept" at the same moment, MySQL lets only one UPDATE change the row;
 * the other sees affectedRows = 0 and is told the pickup is gone. No duplicate assignment is possible.
 *
 * ADMIN CONTROLS (migration 003). A listing an admin "removed" keeps its row and its status; removed_at marks it.
 * Removed listings, listings of a switched-off donor and requests of a switched-off or suspended NGO never show up
 * as something to request or accept, and the guarded UPDATEs below refuse them too.
 */
const db = require('../config/database');
const { nowSql } = require('../utils/time');
const { escapeLike } = require('../utils/validators');

const SELECT = `SELECT d.id, d.donor_id, d.ngo_id, d.volunteer_id, d.food, d.portions, d.pickup_location,
       d.available_date, d.available_from, d.available_until, d.status, d.handover_code, d.created_at, d.requested_at, d.assigned_at, d.delivered_at,
       d.removed_at, d.removal_category, d.removal_reason,
       du.name AS donor_name, du.phone AS donor_phone,
       nu.name AS ngo_name, nu.address_line AS ngo_address, nu.area AS ngo_area, nu.city AS ngo_city, nu.pin_code AS ngo_pin,
       vu.name AS volunteer_name, vu.phone AS volunteer_phone
  FROM donations d
  JOIN users du ON du.id = d.donor_id
  LEFT JOIN users nu ON nu.id = d.ngo_id
  LEFT JOIN users vu ON vu.id = d.volunteer_id`;
const NEWEST_FIRST = ' ORDER BY d.created_at DESC, d.id DESC';

async function findById(id, conn = null) {
  const rows = await db.query(`${SELECT} WHERE d.id = ? AND d.withdrawn_at IS NULL`, [id], conn);
  return rows[0] || null;
}

/** Listings an NGO can request. `q` searches food, donor name and pickup location. */
async function listAvailable({ q, limit }) {
  let where = " WHERE d.status = 'available' AND d.withdrawn_at IS NULL AND d.removed_at IS NULL AND du.deactivated_at IS NULL";
  const params = [];
  if (q) {
    const like = '%' + escapeLike(q.toLowerCase()) + '%';
    where += " AND (LOWER(d.food) LIKE ? ESCAPE '!' OR LOWER(d.pickup_location) LIKE ? ESCAPE '!' OR LOWER(du.name) LIKE ? ESCAPE '!')";
    params.push(like, like, like);
  }
  return db.query(`${SELECT}${where}${NEWEST_FIRST} LIMIT ${Number(limit)}`, params);
}

/**
 * Requested donations that no volunteer has accepted yet. Left out: removed listings, listings whose donor or NGO is
 * switched off, requests of an NGO that is no longer verified, and deliveries this volunteer was removed from by an admin.
 */
async function listOpenPickups(limit, volunteerId = 0) {
  return db.query(
    `${SELECT} WHERE d.status = 'requested' AND d.volunteer_id IS NULL AND d.withdrawn_at IS NULL AND d.removed_at IS NULL
        AND du.deactivated_at IS NULL AND nu.deactivated_at IS NULL AND nu.status = 'verified'
        AND NOT EXISTS (SELECT 1 FROM delivery_events e WHERE e.donation_id = d.id AND e.act = 'reassign' AND e.volunteer_id = ?)
      ${NEWEST_FIRST} LIMIT ${Number(limit)}`,
    [volunteerId || 0]
  );
}

/** Which donations a person is connected to. Admins are connected to all of them. */
function scopeFor(user) {
  switch (user.role) {
    case 'donor':
      return { where: 'd.donor_id = ? AND d.withdrawn_at IS NULL', params: [user.id] };
    case 'ngo':
      return { where: 'd.ngo_id = ? AND d.withdrawn_at IS NULL', params: [user.id] };
    case 'volunteer':
      return { where: 'd.volunteer_id = ? AND d.withdrawn_at IS NULL', params: [user.id] };
    default:
      return { where: 'd.withdrawn_at IS NULL', params: [] };
  }
}

async function listForUser(user, limit) {
  const s = scopeFor(user);
  return db.query(`${SELECT} WHERE ${s.where}${NEWEST_FIRST} LIMIT ${Number(limit)}`, s.params);
}

async function countForUser(user) {
  const s = scopeFor(user);
  const rows = await db.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN d.status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered FROM donations d WHERE ${s.where}`,
    s.params
  );
  return { total: Number(rows[0].total), delivered: Number(rows[0].delivered) };
}

/** The three numbers at the top of every dashboard (the whole platform, counts only). */
async function stats() {
  const rows = await db.query(
    `SELECT COALESCE(SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END), 0) AS available,
            COALESCE(SUM(CASE WHEN status IN ('requested', 'assigned') THEN 1 ELSE 0 END), 0) AS in_progress,
            COALESCE(SUM(CASE WHEN status = 'delivered' THEN portions ELSE 0 END), 0) AS portions_delivered
       FROM donations WHERE withdrawn_at IS NULL AND removed_at IS NULL`
  );
  return {
    available: Number(rows[0].available),
    inProgress: Number(rows[0].in_progress),
    portionsDelivered: Number(rows[0].portions_delivered),
  };
}

async function countsByStatus() {
  const rows = await db.query('SELECT status, COUNT(*) AS n FROM donations WHERE withdrawn_at IS NULL AND removed_at IS NULL GROUP BY status');
  const out = { available: 0, requested: 0, assigned: 0, delivered: 0 };
  rows.forEach((r) => {
    out[r.status] = Number(r.n);
  });
  return out;
}

async function removedCount() {
  const rows = await db.query('SELECT COUNT(*) AS n FROM donations WHERE withdrawn_at IS NULL AND removed_at IS NOT NULL');
  return Number(rows[0].n);
}

async function withdrawnCount() {
  const rows = await db.query('SELECT COUNT(*) AS n FROM donations WHERE withdrawn_at IS NOT NULL');
  return Number(rows[0].n);
}

async function insert(donorId, v, conn) {
  const now = nowSql();
  const res = await db.run(
    `INSERT INTO donations (donor_id, food, portions, pickup_location, available_date, available_from, available_until, food_safety_confirmed, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'available', ?, ?)`,
    [donorId, v.food, v.portions, v.pickupLocation, v.availableDate || null, v.availableFrom, v.availableUntil, now, now],
    conn
  );
  return Number(res.insertId);
}

/** available -> requested. False means somebody else was first (or it was withdrawn). */
async function markRequested({ id, ngoId, code }, conn) {
  const now = nowSql();
  const res = await db.run(
    `UPDATE donations SET status = 'requested', ngo_id = ?, handover_code = ?, code_failed_attempts = 0, code_locked_until = NULL,
            requested_at = ?, updated_at = ?
      WHERE id = ? AND status = 'available' AND withdrawn_at IS NULL AND removed_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM users du WHERE du.id = donations.donor_id AND du.deactivated_at IS NOT NULL)`,
    [ngoId, code, now, now, id],
    conn
  );
  return res.affectedRows === 1;
}

/** requested -> assigned. Only one volunteer can win. */
async function markAssigned({ id, volunteerId }, conn) {
  const now = nowSql();
  const res = await db.run(
    `UPDATE donations SET status = 'assigned', volunteer_id = ?, assigned_at = ?, updated_at = ?
      WHERE id = ? AND status = 'requested' AND volunteer_id IS NULL AND withdrawn_at IS NULL AND removed_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM users du WHERE du.id = donations.donor_id AND du.deactivated_at IS NOT NULL)
        AND EXISTS (SELECT 1 FROM users nu WHERE nu.id = donations.ngo_id AND nu.deactivated_at IS NULL AND nu.status = 'verified')
        AND NOT EXISTS (SELECT 1 FROM delivery_events e WHERE e.donation_id = donations.id AND e.act = 'reassign' AND e.volunteer_id = ?)`,
    [volunteerId, now, now, id, volunteerId],
    conn
  );
  return res.affectedRows === 1;
}

/** Locks the row while a delivery is being completed so two attempts cannot run at once. */
async function lockForCompletion(id, conn) {
  const rows = await db.query(
    `SELECT id, donor_id, ngo_id, volunteer_id, status, handover_code, code_failed_attempts, code_locked_until, removed_at
       FROM donations WHERE id = ? AND withdrawn_at IS NULL FOR UPDATE`,
    [id],
    conn
  );
  return rows[0] || null;
}

/**
 * Locks one donation (so two actions on it cannot interleave) and returns it together with the facts the visibility
 * rules need: is the donor / NGO switched off, is the NGO still verified, and was this volunteer removed from it before.
 * The row is locked first and the other facts are read afterwards, so no user rows stay locked.
 */
async function lockWithParties(id, volunteerId, conn) {
  const rows = await db.query(
    `SELECT id, donor_id, ngo_id, volunteer_id, food, portions, status, removed_at
       FROM donations WHERE id = ? AND withdrawn_at IS NULL FOR UPDATE`,
    [id],
    conn
  );
  const d = rows[0];
  if (!d) return null;
  const donor = (await db.query('SELECT deactivated_at FROM users WHERE id = ?', [d.donor_id], conn))[0];
  const ngo = d.ngo_id ? (await db.query('SELECT deactivated_at, status FROM users WHERE id = ?', [d.ngo_id], conn))[0] : null;
  const barred = volunteerId
    ? (await db.query("SELECT 1 AS x FROM delivery_events WHERE donation_id = ? AND act = 'reassign' AND volunteer_id = ? LIMIT 1", [id, volunteerId], conn)).length > 0
    : false;
  return {
    ...d,
    donor_off: Boolean(donor && donor.deactivated_at),
    ngo_off: Boolean(ngo && ngo.deactivated_at),
    ngo_status: ngo ? ngo.status : null,
    barred,
  };
}

async function saveCodeAttempts({ id, attempts, lockedUntil }, conn) {
  await db.run('UPDATE donations SET code_failed_attempts = ?, code_locked_until = ?, updated_at = ? WHERE id = ?', [
    attempts,
    lockedUntil,
    nowSql(),
    id,
  ], conn);
}

/** assigned -> delivered, only for the assigned volunteer. The code is erased: it is no longer needed. */
async function markDelivered({ id, volunteerId }, conn) {
  const now = nowSql();
  const res = await db.run(
    `UPDATE donations SET status = 'delivered', delivered_at = ?, handover_code = NULL, code_failed_attempts = 0,
            code_locked_until = NULL, updated_at = ?
      WHERE id = ? AND status = 'assigned' AND volunteer_id = ? AND removed_at IS NULL`,
    [now, now, id, volunteerId],
    conn
  );
  return res.affectedRows === 1;
}

/** A donor withdraws their own listing while it is still "available". The row is kept (soft delete). */
async function markWithdrawn({ id, donorId }, conn) {
  const now = nowSql();
  const res = await db.run(
    "UPDATE donations SET withdrawn_at = ?, updated_at = ? WHERE id = ? AND donor_id = ? AND status = 'available' AND withdrawn_at IS NULL AND removed_at IS NULL",
    [now, now, id, donorId],
    conn
  );
  return res.affectedRows === 1;
}

/* ------------------------------------------------------------------ admin controls */

/** Hides a listing from everyone but the people on it and the admins. The row, status and history stay. */
async function markRemoved({ id, adminId, category, reason }, conn) {
  const now = nowSql();
  const res = await db.run(
    `UPDATE donations SET removed_at = ?, removed_by = ?, removal_category = ?, removal_reason = ?, updated_at = ?
      WHERE id = ? AND withdrawn_at IS NULL AND removed_at IS NULL AND status <> 'delivered'`,
    [now, adminId, category, reason, now, id],
    conn
  );
  return res.affectedRows === 1;
}

async function markRestored({ id }, conn) {
  const res = await db.run(
    `UPDATE donations SET removed_at = NULL, removed_by = NULL, removal_category = NULL, removal_reason = NULL, updated_at = ?
      WHERE id = ? AND withdrawn_at IS NULL AND removed_at IS NOT NULL`,
    [nowSql(), id],
    conn
  );
  return res.affectedRows === 1;
}

/** assigned -> requested again (an admin unassigned the volunteer). A NEW handover code is made. */
async function reopenPickup({ id, code }, conn) {
  const now = nowSql();
  const res = await db.run(
    `UPDATE donations SET status = 'requested', volunteer_id = NULL, assigned_at = NULL, requested_at = ?, handover_code = ?,
            code_failed_attempts = 0, code_locked_until = NULL, updated_at = ?
      WHERE id = ? AND status = 'assigned' AND withdrawn_at IS NULL AND removed_at IS NULL`,
    [now, code, now, id],
    conn
  );
  return res.affectedRows === 1;
}

/** requested or assigned -> available again (an admin cancelled the delivery). The code is erased. */
async function cancelRequest({ id }, conn) {
  const res = await db.run(
    `UPDATE donations SET status = 'available', ngo_id = NULL, volunteer_id = NULL, handover_code = NULL,
            code_failed_attempts = 0, code_locked_until = NULL, requested_at = NULL, assigned_at = NULL, updated_at = ?
      WHERE id = ? AND status IN ('requested', 'assigned') AND withdrawn_at IS NULL AND removed_at IS NULL`,
    [nowSql(), id],
    conn
  );
  return res.affectedRows === 1;
}

module.exports = {
  lockWithParties,
  markRemoved,
  markRestored,
  reopenPickup,
  cancelRequest,
  removedCount,
  findById,
  listAvailable,
  listOpenPickups,
  listForUser,
  countForUser,
  stats,
  countsByStatus,
  withdrawnCount,
  insert,
  markRequested,
  markAssigned,
  lockForCompletion,
  saveCodeAttempts,
  markDelivered,
  markWithdrawn,
};
