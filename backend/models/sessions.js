'use strict';
const db = require('../config/database');
const config = require('../config/env');
const { newSessionToken, sha256Hex } = require('../utils/crypto');
const { toSql, addSecondsSql } = require('../utils/time');

/** Creates a login session and returns the secret token for the cookie. Only the hash is saved. */
async function create(userId) {
  const token = newSessionToken();
  const now = new Date();
  await db.run('INSERT INTO sessions (id, user_id, created_at, last_activity_at, expires_at) VALUES (?, ?, ?, ?, ?)', [
    sha256Hex(token),
    userId,
    toSql(now),
    toSql(now),
    addSecondsSql(config.session.maxHours * 3600, now),
  ]);
  return token;
}

/**
 * Finds a live session and its user. A session ends after the idle time (default 10 minutes
 * without activity) or after its maximum lifetime, whichever comes first.
 */
async function find(token) {
  const now = new Date();
  const rows = await db.query(
    `SELECT s.id AS session_id, u.id, u.username, u.name, u.role, u.status, u.phone,
            u.address_line, u.area, u.city, u.pin_code, u.created_at,
            u.suspended_at, u.suspension_reason, u.rejected_at, u.rejection_reason, u.deactivated_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > ? AND s.last_activity_at > ?`,
    [sha256Hex(token), toSql(now), addSecondsSql(-config.session.idleMinutes * 60, now)]
  );
  return rows[0] || null;
}

/** Marks the session as active now. Skipped if it was already refreshed in the last 30 seconds. */
async function touch(sessionId) {
  const now = new Date();
  await db.run('UPDATE sessions SET last_activity_at = ? WHERE id = ? AND last_activity_at < ?', [
    toSql(now),
    sessionId,
    addSecondsSql(-30, now),
  ]);
}

async function destroy(token) {
  await db.run('DELETE FROM sessions WHERE id = ?', [sha256Hex(token)]);
}

/** Removes every session of a person (used when an admin switches an account back on). Only session rows are deleted. */
async function destroyAllForUser(userId, conn = null) {
  const res = await db.run('DELETE FROM sessions WHERE user_id = ?', [userId], conn);
  return res.affectedRows;
}

/** Housekeeping: removes sessions that can never be used again. Only session rows are deleted. */
async function purgeExpired() {
  const now = new Date();
  const res = await db.run('DELETE FROM sessions WHERE expires_at < ? OR last_activity_at < ?', [
    toSql(now),
    addSecondsSql(-config.session.idleMinutes * 60, now),
  ]);
  return res.affectedRows;
}

module.exports = { create, find, touch, destroy, destroyAllForUser, purgeExpired };
