'use strict';
const db = require('../config/database');
const { nowSql } = require('../utils/time');

/** Adds the same in-app notification for each listed user (one row per person, so it works on every device). */
async function toUsers(conn, userIds, { kind, message, donationId = null }) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(Number))];
  if (!ids.length) return;
  const now = nowSql();
  const rows = ids.map(() => '(?, ?, ?, ?, 0, ?)').join(', ');
  const params = [];
  ids.forEach((id) => params.push(id, donationId, kind, message, now));
  await db.run(`INSERT INTO notifications (user_id, donation_id, kind, message, is_read, created_at) VALUES ${rows}`, params, conn);
}

/** Adds an in-app notification for every user with a role (for example all volunteers). Switched-off accounts are skipped. */
async function toRole(conn, role, { kind, message, donationId = null }, exceptIds = []) {
  const except = [...new Set((exceptIds || []).filter(Boolean).map(Number))];
  await db.run(
    `INSERT INTO notifications (user_id, donation_id, kind, message, is_read, created_at)
     SELECT id, ?, ?, ?, 0, ? FROM users WHERE role = ? AND deactivated_at IS NULL${except.length ? ` AND id NOT IN (${except.map(() => '?').join(', ')})` : ''}`,
    [donationId, kind, message, nowSql(), role, ...except],
    conn
  );
}

async function listForUser(userId, limit) {
  return db.query(
    `SELECT id, donation_id, kind, message, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ${Number(limit)}`,
    [userId]
  );
}

async function unreadCount(userId) {
  const rows = await db.query('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', [userId]);
  return Number(rows[0].n);
}

async function markAllRead(userId) {
  await db.run('UPDATE notifications SET is_read = 1, read_at = ? WHERE user_id = ? AND is_read = 0', [nowSql(), userId]);
}

module.exports = { toUsers, toRole, listForUser, unreadCount, markAllRead };
