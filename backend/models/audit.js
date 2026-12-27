'use strict';
const db = require('../config/database');
const { nowSql } = require('../utils/time');
const { escapeLike } = require('../utils/validators');
const { LABEL, GROUPS } = require('../utils/adminLabels');

/**
 * The audit trail. Two kinds of lines share one table:
 *   scope 'system' - what the platform does (sign-ins, blocked attempts, deliveries ...). All lines that existed before still are.
 *   scope 'admin'  - what an administrator decided, with what it was done to, the reason given and a few details.
 * Lines are only ever added, never changed or deleted.
 */

/**
 * Writes one line. `user` can be null (a visitor who is not logged in).
 * Admin lines also pass: scope 'admin', target { type, id, label }, reason, detail (a small object).
 */
async function log({ user, action, details, scope = 'system', target = null, reason = null, detail = null }, conn = null) {
  await db.run(
    `INSERT INTO audit_log (user_id, actor_name, action, details, scope, target_type, target_id, target_label, reason, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      user ? user.id : null,
      String(user ? user.name : 'visitor').slice(0, 40),
      String(action).slice(0, 40),
      String(details).slice(0, 500),
      scope === 'admin' ? 'admin' : 'system',
      target ? String(target.type).slice(0, 20) : null,
      target && target.id != null ? String(target.id).slice(0, 40) : null,
      target ? String(target.label || '').slice(0, 200) : null,
      reason ? String(reason).slice(0, 500) : null,
      detail ? JSON.stringify(detail).slice(0, 4000) : null,
      nowSql(),
    ],
    conn
  );
}

/** One admin action. The plain-English summary in `details` keeps the older /api/admin/audit-log view readable. */
async function logAdmin({ admin, action, target, reason = '', detail = null }, conn = null) {
  const label = LABEL[action] || action;
  const summary = `${label}: ${target.label}${reason ? ` (${reason})` : ''}`;
  await log({ user: admin, action, details: summary, scope: 'admin', target, reason, detail }, conn);
}

/** Same as log() but never throws: used outside transactions where a logging problem must not break the request. */
async function logSafe(entry, conn = null) {
  try {
    await log(entry, conn);
  } catch (err) {
    console.error('[audit] could not write audit entry:', err.message);
  }
}

/** Everything, newest first (the original admin audit-log view). */
async function list(limit) {
  return db.query(`SELECT id, actor_name, action, details, created_at FROM audit_log ORDER BY id DESC LIMIT ${Number(limit)}`);
}

async function count() {
  const rows = await db.query('SELECT COUNT(*) AS n FROM audit_log');
  return Number(rows[0].n);
}

/* ------------------------------------------------------------------ the admin dashboard's audit log */

// Lines written by the first version of the NGO "Verify" button (before this log had structure) still belong here.
const ADMIN_LINE = "(a.scope = 'admin' OR a.action = 'ngo.verified')";

/** Admin lines, newest first. cat = ngo | user | donation | delivery | report | system. q searches who, what, which account/donation and why. */
async function listAdmin({ cat = '', q = '', limit = 40 }) {
  let where = ` WHERE ${ADMIN_LINE}`;
  const params = [];
  if (cat && GROUPS.includes(cat)) {
    where += " AND a.action LIKE ? ESCAPE '!'";
    params.push(escapeLike(cat) + '.%');
  }
  if (q) {
    const like = '%' + escapeLike(q.toLowerCase()) + '%';
    where += " AND (LOWER(a.actor_name) LIKE ? ESCAPE '!' OR LOWER(a.target_label) LIKE ? ESCAPE '!' OR LOWER(a.reason) LIKE ? ESCAPE '!' OR LOWER(a.details) LIKE ? ESCAPE '!')";
    params.push(like, like, like, like);
  }
  const lim = Math.max(1, Math.min(Number(limit) || 40, 500));
  const items = await db.query(
    `SELECT a.id, a.user_id, a.actor_name, a.action, a.details, a.target_type, a.target_id, a.target_label, a.reason, a.detail, a.created_at
       FROM audit_log a${where} ORDER BY a.id DESC LIMIT ${lim}`,
    params
  );
  const total = Number((await db.query(`SELECT COUNT(*) AS n FROM audit_log a${where}`, params))[0].n);
  const all = Number((await db.query(`SELECT COUNT(*) AS n FROM audit_log a WHERE ${ADMIN_LINE}`))[0].n);
  return { items, total, all };
}

/** The latest admin lines (the "Recent admin activity" list on the Overview). */
async function recentAdmin(limit = 6) {
  return db.query(
    `SELECT a.id, a.user_id, a.actor_name, a.action, a.details, a.target_type, a.target_id, a.target_label, a.reason, a.detail, a.created_at
       FROM audit_log a WHERE ${ADMIN_LINE} ORDER BY a.id DESC LIMIT ${Number(limit)}`
  );
}

/** Platform activity (sign-ins, blocked attempts, deliveries): the collapsible "System activity" panel. */
async function listSystem(limit = 30) {
  return db.query(
    `SELECT id, actor_name, action, details, created_at FROM audit_log WHERE scope = 'system' AND action <> 'ngo.verified' ORDER BY id DESC LIMIT ${Number(limit)}`
  );
}

async function countSystem() {
  const rows = await db.query("SELECT COUNT(*) AS n FROM audit_log WHERE scope = 'system' AND action <> 'ngo.verified'");
  return Number(rows[0].n);
}

module.exports = { log, logAdmin, logSafe, list, count, listAdmin, recentAdmin, listSystem, countSystem };
