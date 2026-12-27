'use strict';
const db = require('../config/database');
const { nowSql } = require('../utils/time');

const COLUMNS =
  'id, username, name, role, status, password_hash, phone, address_line, area, city, pin_code, verified_at, last_login_at, created_at, ' +
  'verification_note, rejected_at, rejection_reason, suspended_at, suspension_reason, deactivated_at, deactivation_reason, is_demo';

async function findById(id, conn = null) {
  const rows = await db.query(`SELECT ${COLUMNS} FROM users WHERE id = ?`, [id], conn);
  return rows[0] || null;
}

async function findByUsername(username) {
  const rows = await db.query(`SELECT ${COLUMNS} FROM users WHERE username = ?`, [username]);
  return rows[0] || null;
}

/** True if the username OR the display name is already used (names are unique so nobody can pose as an NGO). */
async function isTaken(username, name, conn = null) {
  const rows = await db.query('SELECT id FROM users WHERE username = ? OR name = ? LIMIT 1', [username, name], conn);
  return rows.length > 0;
}

async function create(u, conn = null) {
  const now = nowSql();
  const loc = u.location || {};
  const res = await db.run(
    `INSERT INTO users (username, name, role, status, password_hash, phone, address_line, area, city, pin_code, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [u.username, u.name, u.role, u.status, u.passwordHash, u.phone || null, loc.address || null, loc.area || null, loc.city || null, loc.pin || null, now, now],
    conn
  );
  return Number(res.insertId);
}

async function setPhone(id, phone) {
  await db.run('UPDATE users SET phone = ?, updated_at = ? WHERE id = ?', [phone, nowSql(), id]);
}

async function setLocation(id, l) {
  await db.run('UPDATE users SET address_line = ?, area = ?, city = ?, pin_code = ?, updated_at = ? WHERE id = ?', [
    l.address,
    l.area,
    l.city,
    l.pin,
    nowSql(),
    id,
  ]);
}

async function touchLogin(id) {
  const now = nowSql();
  await db.run('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', [now, now, id]);
}

async function setPassword(id, passwordHash) {
  await db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [passwordHash, nowSql(), id]);
}

/** NGOs that are waiting for an admin's decision, oldest first. */
async function listPendingNgos() {
  return db.query(
    "SELECT id, username, name, address_line, area, city, pin_code, created_at FROM users WHERE role = 'ngo' AND status = 'pending' AND deactivated_at IS NULL ORDER BY created_at ASC, id ASC"
  );
}

/** One account, locked for the rest of the transaction, so two admins cannot change it at the same moment. */
async function lockById(id, conn) {
  const rows = await db.query(`SELECT ${COLUMNS} FROM users WHERE id = ? FOR UPDATE`, [id], conn);
  return rows[0] || null;
}

/*
 * The admin decisions. Every one is a single UPDATE that also checks the CURRENT state, so a decision can never be
 * applied to an account that is no longer in the state the admin saw. They return false when nothing was changed.
 */

/** pending or rejected -> verified. (A rejected application can be approved after all.) */
async function verifyNgo({ ngoId, adminId, note }, conn = null) {
  const now = nowSql();
  const res = await db.run(
    `UPDATE users SET status = 'verified', verified_by = ?, verified_at = ?, verification_note = ?,
            rejected_by = NULL, rejected_at = NULL, rejection_reason = NULL, updated_at = ?
      WHERE id = ? AND role = 'ngo' AND status IN ('pending', 'rejected') AND deactivated_at IS NULL`,
    [adminId, now, note || null, now, ngoId],
    conn
  );
  return res.affectedRows === 1;
}

/** pending -> rejected. */
async function rejectNgo({ ngoId, adminId, reason }, conn = null) {
  const now = nowSql();
  const res = await db.run(
    `UPDATE users SET status = 'rejected', rejected_by = ?, rejected_at = ?, rejection_reason = ?, updated_at = ?
      WHERE id = ? AND role = 'ngo' AND status = 'pending' AND deactivated_at IS NULL`,
    [adminId, now, reason, now, ngoId],
    conn
  );
  return res.affectedRows === 1;
}

/** verified -> suspended. */
async function suspendNgo({ ngoId, adminId, reason }, conn = null) {
  const now = nowSql();
  const res = await db.run(
    `UPDATE users SET status = 'suspended', suspended_by = ?, suspended_at = ?, suspension_reason = ?, updated_at = ?
      WHERE id = ? AND role = 'ngo' AND status = 'verified' AND deactivated_at IS NULL`,
    [adminId, now, reason, now, ngoId],
    conn
  );
  return res.affectedRows === 1;
}

/** suspended -> verified. */
async function reactivateNgo({ ngoId }, conn = null) {
  const res = await db.run(
    `UPDATE users SET status = 'verified', suspended_by = NULL, suspended_at = NULL, suspension_reason = NULL, updated_at = ?
      WHERE id = ? AND role = 'ngo' AND status = 'suspended' AND deactivated_at IS NULL`,
    [nowSql(), ngoId],
    conn
  );
  return res.affectedRows === 1;
}

/** Switches an account off (it cannot sign in). Nothing is deleted. Admins cannot be switched off this way. */
async function deactivate({ userId, adminId, reason }, conn = null) {
  const now = nowSql();
  const res = await db.run(
    `UPDATE users SET deactivated_by = ?, deactivated_at = ?, deactivation_reason = ?, updated_at = ?
      WHERE id = ? AND role IN ('donor', 'ngo', 'volunteer') AND deactivated_at IS NULL`,
    [adminId, now, reason, now, userId],
    conn
  );
  return res.affectedRows === 1;
}

async function reactivateAccount({ userId }, conn = null) {
  const res = await db.run(
    `UPDATE users SET deactivated_by = NULL, deactivated_at = NULL, deactivation_reason = NULL, updated_at = ?
      WHERE id = ? AND role IN ('donor', 'ngo', 'volunteer') AND deactivated_at IS NOT NULL`,
    [nowSql(), userId],
    conn
  );
  return res.affectedRows === 1;
}

/** Donations that are still moving and involve this person (listed, requested or assigned; not removed, not delivered). */
async function involvedCount(user, conn = null) {
  const col = { donor: 'donor_id', ngo: 'ngo_id', volunteer: 'volunteer_id' }[user.role];
  if (!col) return 0;
  const rows = await db.query(
    `SELECT COUNT(*) AS n FROM donations WHERE ${col} = ? AND withdrawn_at IS NULL AND removed_at IS NULL AND status <> 'delivered'`,
    [user.id],
    conn
  );
  return Number(rows[0].n);
}

/** Admins who can still sign in (they are the ones told about new reports). */
async function activeAdminIds(conn = null) {
  const rows = await db.query("SELECT id FROM users WHERE role = 'admin' AND deactivated_at IS NULL", [], conn);
  return rows.map((r) => Number(r.id));
}

async function countsByRoleStatus() {
  return db.query('SELECT role, status, COUNT(*) AS n FROM users GROUP BY role, status');
}

async function adminCount() {
  const rows = await db.query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'");
  return Number(rows[0].n);
}

async function createAdmin({ username, name, passwordHash }) {
  const now = nowSql();
  const res = await db.run(
    "INSERT INTO users (username, name, role, status, password_hash, created_at, updated_at) VALUES (?, ?, 'admin', 'active', ?, ?, ?)",
    [username, name, passwordHash, now, now]
  );
  return Number(res.insertId);
}

module.exports = {
  lockById,
  rejectNgo,
  suspendNgo,
  reactivateNgo,
  deactivate,
  reactivateAccount,
  involvedCount,
  activeAdminIds,
  findById,
  findByUsername,
  isTaken,
  create,
  setPhone,
  setLocation,
  touchLogin,
  setPassword,
  listPendingNgos,
  verifyNgo,
  countsByRoleStatus,
  adminCount,
  createAdmin,
};
