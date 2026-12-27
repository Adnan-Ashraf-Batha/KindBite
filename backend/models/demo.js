'use strict';
/**
 * "Reset demo data" puts the DEMO accounts back to the starting demo scenario (three donations: one available, one
 * requested, one delivered) so a presentation can be run again.
 *
 * SAFETY. This is the one operation that deletes rows, so it is fenced in on every side:
 *   1. The route refuses it unless DEMO_RESET=true and NODE_ENV is not "production" (config/env.js, controllers/adminActions).
 *   2. It only ever touches DEMO accounts: users.is_demo = 1. That flag is set only by `npm run seed:dev`, and only on
 *      accounts whose password is the public demo password. A real account can never carry the flag.
 *   3. A donation counts as demo data only when EVERY account on it (donor, NGO, volunteer) is a demo account.
 *      A donation that involves even one real account is left exactly as it is.
 *   4. Only notifications addressed to demo accounts are removed. Accounts, reports, notes and the audit log are kept.
 *   5. It runs inside the caller's transaction: if anything fails, nothing at all changes.
 *   6. If the demo accounts are not there (a real installation), it stops and changes nothing.
 */
const db = require('../config/database');
const { nowSql } = require('../utils/time');
const { conflict } = require('../utils/errors');

const DEMO_USERNAMES = ['bakery', 'meridian', 'sunrise', 'hope', 'dan'];
const NOT_SET_UP =
  'The demo accounts are not set up on this server, so there is nothing to reset. (Run "npm run seed:dev" on a development database first.)';

const DEMO_ONLY = `d.donor_id IN (SELECT id FROM users WHERE is_demo = 1)
   AND (d.ngo_id IS NULL OR d.ngo_id IN (SELECT id FROM users WHERE is_demo = 1))
   AND (d.volunteer_id IS NULL OR d.volunteer_id IN (SELECT id FROM users WHERE is_demo = 1))`;

/** How many rows a reset would remove right now (no change is made). */
async function preview(conn = null) {
  const demo = await db.query('SELECT COUNT(*) AS n FROM users WHERE is_demo = 1', [], conn);
  const d = await db.query(`SELECT COUNT(*) AS n FROM donations d WHERE ${DEMO_ONLY}`, [], conn);
  const n = await db.query('SELECT COUNT(*) AS n FROM notifications WHERE user_id IN (SELECT id FROM users WHERE is_demo = 1)', [], conn);
  return { demoAccounts: Number(demo[0].n), donations: Number(d[0].n), notifications: Number(n[0].n) };
}

/** Must be called inside db.withTransaction(). Returns what was removed and what was created. */
async function reset(conn) {
  const accounts = await db.query(
    `SELECT id, username FROM users WHERE is_demo = 1 AND username IN (${DEMO_USERNAMES.map(() => '?').join(', ')}) FOR UPDATE`,
    DEMO_USERNAMES,
    conn
  );
  const id = Object.fromEntries(accounts.map((u) => [u.username, Number(u.id)]));
  if (DEMO_USERNAMES.some((name) => !id[name])) throw conflict(NOT_SET_UP, 'NO_DEMO_DATA');

  // 1) Remove demo-only donations (explicit ids, so exactly what is deleted is known).
  const doomed = (await db.query(`SELECT d.id FROM donations d WHERE ${DEMO_ONLY}`, [], conn)).map((r) => Number(r.id));
  if (doomed.length) {
    await db.run(`DELETE FROM donations WHERE id IN (${doomed.map(() => '?').join(', ')})`, doomed, conn);
  }
  // 2) Remove the notifications addressed to demo accounts.
  const gone = await db.run('DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE is_demo = 1)', [], conn);

  // 3) Put the starting scenario back (the same three donations and notifications as database/sample-data.sql).
  const now = nowSql();
  const add = async (d) => {
    const res = await db.run(
      `INSERT INTO donations (donor_id, ngo_id, volunteer_id, food, portions, pickup_location, available_from, available_until,
                              food_safety_confirmed, status, handover_code, requested_at, assigned_at, delivered_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
      [d.donor, d.ngo || null, d.vol || null, d.food, d.portions, d.where, d.from, d.until, d.status, d.code || null,
        d.requested ? now : null, d.assigned ? now : null, d.delivered ? now : null, now, now],
      conn
    );
    return Number(res.insertId);
  };
  const bread = await add({ donor: id.bakery, food: 'Assorted bread and pastries', portions: 40, where: '12 Market Street', from: '18:00:00', until: '20:00:00', status: 'available' });
  const biryani = await add({ donor: id.meridian, ngo: id.hope, food: 'Vegetable biryani from the banquet', portions: 120, where: 'Grand Meridian, service gate', from: '22:00:00', until: '23:30:00', status: 'requested', code: '4821', requested: true });
  await add({ donor: id.sunrise, ngo: id.hope, vol: id.dan, food: 'Packed lunch boxes', portions: 60, where: '45 Lake Road', from: '14:00:00', until: '16:00:00', status: 'delivered', requested: true, assigned: true, delivered: true });

  const note = (userId, donationId, kind, message) =>
    db.run('INSERT INTO notifications (user_id, donation_id, kind, message, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)', [userId, donationId, kind, message, now], conn);
  await note(id.hope, bread, 'listing.created', 'New surplus: 40 portions of Assorted bread and pastries at 12 Market Street, 18:00–20:00.');
  const asked = 'Hope Kitchen requested Vegetable biryani from the banquet. A volunteer is needed at Grand Meridian, service gate.';
  await note(id.dan, biryani, 'request.created', asked);
  await note(id.meridian, biryani, 'request.created', asked);

  return { donationsRemoved: doomed.length, notificationsRemoved: Number(gone.affectedRows), donationsCreated: 3, notificationsCreated: 3 };
}

module.exports = { DEMO_USERNAMES, NOT_SET_UP, preview, reset };
