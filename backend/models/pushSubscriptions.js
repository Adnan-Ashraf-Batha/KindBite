'use strict';
/**
 * Storage for Web Push subscriptions. This file only talks to MySQL; encryption and
 * decryption of `sub_enc` is done by utils/push.js. Rows are always tied to ONE user.
 */
const db = require('../config/database');
const { nowSql } = require('../utils/time');

/**
 * Saves a device for a user. A device (endpoint) belongs to exactly one account at a time:
 * if someone else logs in on the same phone and turns alerts on, the device moves to them.
 */
async function save({ userId, endpointHash, endpointHost, subEnc, maxPerUser }) {
  const now = nowSql();
  return db.withTransaction(async (conn) => {
    let created = false;
    const existing = await db.query('SELECT id FROM push_subscriptions WHERE endpoint_hash = ? FOR UPDATE', [endpointHash], conn);
    if (existing.length) {
      await db.run(
        'UPDATE push_subscriptions SET user_id = ?, endpoint_host = ?, sub_enc = ?, failure_count = 0, last_failure_at = NULL, updated_at = ? WHERE id = ?',
        [userId, endpointHost, subEnc, now, existing[0].id],
        conn
      );
    } else {
      await db.run(
        'INSERT INTO push_subscriptions (user_id, endpoint_hash, endpoint_host, sub_enc, failure_count, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)',
        [userId, endpointHash, endpointHost, subEnc, now, now],
        conn
      );
      created = true;
    }
    // Keep at most `maxPerUser` devices per account: the least recently used ones are dropped.
    const extra = await db.query(
      `SELECT id FROM push_subscriptions WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1000 OFFSET ${Number(maxPerUser)}`,
      [userId],
      conn
    );
    for (const row of extra) await db.run('DELETE FROM push_subscriptions WHERE id = ?', [row.id], conn);
    return { created };
  });
}

/** Removes one device, but only if it belongs to this user. Returns true if something was removed. */
async function removeForUser(userId, endpointHash) {
  const res = await db.run('DELETE FROM push_subscriptions WHERE endpoint_hash = ? AND user_id = ?', [endpointHash, userId]);
  return res.affectedRows > 0;
}

async function removeById(id) {
  await db.run('DELETE FROM push_subscriptions WHERE id = ?', [id]);
}

async function listForUsers(userIds) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(Number))];
  if (!ids.length) return [];
  const marks = ids.map(() => '?').join(', ');
  return db.query(`SELECT id, user_id, endpoint_hash, sub_enc, failure_count FROM push_subscriptions WHERE user_id IN (${marks})`, ids);
}

/** Everyone with a role, except accounts an admin switched off. (listForUsers names exact people and does not filter.) */
async function listForRole(role) {
  return db.query(
    'SELECT ps.id, ps.user_id, ps.endpoint_hash, ps.sub_enc, ps.failure_count FROM push_subscriptions ps JOIN users u ON u.id = ps.user_id WHERE u.role = ? AND u.deactivated_at IS NULL',
    [role]
  );
}

async function recordSuccess(id) {
  const now = nowSql();
  await db.run('UPDATE push_subscriptions SET failure_count = 0, last_success_at = ?, updated_at = ? WHERE id = ?', [now, now, id]);
}

/** Counts a failed delivery. Returns the new failure count. */
async function recordFailure(id) {
  const now = nowSql();
  await db.run('UPDATE push_subscriptions SET failure_count = failure_count + 1, last_failure_at = ?, updated_at = ? WHERE id = ?', [now, now, id]);
  const rows = await db.query('SELECT failure_count FROM push_subscriptions WHERE id = ?', [id]);
  return rows[0] ? Number(rows[0].failure_count) : 0;
}

async function countForUser(userId) {
  const rows = await db.query('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?', [userId]);
  return Number(rows[0].n);
}

module.exports = { save, removeForUser, removeById, listForUsers, listForRole, recordSuccess, recordFailure, countForUser };
