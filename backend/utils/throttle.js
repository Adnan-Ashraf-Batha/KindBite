'use strict';
/**
 * Login throttling (kept in memory; resets when the server restarts).
 *
 * The attempt is COUNTED BEFORE the password is checked, so even 100 simultaneous guesses
 * cannot sneak past the limit.
 *   - per username + IP:  5 tries -> wait 30 s, 10 -> 5 min, 15 -> 15 min, 20+ -> 1 hour
 *   - per IP (failed logins only): 40 tries in 15 minutes -> wait 15 min
 */
const { tooMany } = require('./errors');

const store = new Map(); // key -> { count, windowStart, lockedUntil }
const USER_WINDOW_MS = 60 * 60 * 1000;
const IP_WINDOW_MS = 15 * 60 * 1000;
const USER_LOCK_SECONDS = [30, 300, 900, 3600];
const IP_LIMIT = 40;
const IP_LOCK_SECONDS = 900;

function entry(key, windowMs, now) {
  let e = store.get(key);
  if (!e || (now - e.windowStart > windowMs && !(e.lockedUntil > now))) {
    e = { count: 0, windowStart: now, lockedUntil: 0 };
    store.set(key, e);
  }
  return e;
}

function beginLoginAttempt(username, ip, now = Date.now()) {
  const keys = { user: `u:${username}|${ip}`, ip: `ip:${ip}` };
  for (const k of [keys.user, keys.ip]) {
    const e = store.get(k);
    if (e && e.lockedUntil > now) {
      const wait = Math.ceil((e.lockedUntil - now) / 1000);
      throw tooMany(`Too many attempts. Try again in ${wait} seconds.`, wait);
    }
  }
  const u = entry(keys.user, USER_WINDOW_MS, now);
  u.count += 1;
  if (u.count % 5 === 0) {
    const tier = Math.min(u.count / 5 - 1, USER_LOCK_SECONDS.length - 1);
    u.lockedUntil = now + USER_LOCK_SECONDS[tier] * 1000;
  }
  const i = entry(keys.ip, IP_WINDOW_MS, now);
  i.count += 1;
  if (i.count % IP_LIMIT === 0) i.lockedUntil = now + IP_LOCK_SECONDS * 1000;
  return keys;
}

/** A correct password clears the username counter and gives the IP its attempt back. */
function loginSucceeded(keys) {
  store.delete(keys.user);
  const i = store.get(keys.ip);
  if (i && i.count > 0) i.count -= 1;
}

const timer = setInterval(() => {
  const now = Date.now();
  for (const [k, e] of store) if (e.lockedUntil <= now && now - e.windowStart > 2 * USER_WINDOW_MS) store.delete(k);
}, 10 * 60 * 1000);
if (timer.unref) timer.unref();

module.exports = { beginLoginAttempt, loginSucceeded, _reset: () => store.clear() };
