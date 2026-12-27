'use strict';
const V = require('../utils/validators');
const db = require('../config/database');
const users = require('../models/users');
const sessions = require('../models/sessions');
const audit = require('../models/audit');
const notifications = require('../models/notifications');
const push = require('../utils/push');
const throttle = require('../utils/throttle');
const { hashPassword, verifyPassword, dummyHash } = require('../utils/passwords');
const { badRequest, conflict, unauthorized, forbidden } = require('../utils/errors');
const { serializeUser } = require('../utils/serializers');
const { readSessionToken, setSessionCookie, clearSessionCookie } = require('../middleware/auth');

const TAKEN = 'That username or name is already taken.';
const PUBLIC_ROLES = ['donor', 'ngo', 'volunteer']; // "admin" can never be created from the website

/** POST /api/auth/register */
exports.register = async (req, res) => {
  const b = req.body || {};
  const username = V.username(b.username);
  const name = V.displayName(b.name);
  const role = typeof b.role === 'string' ? b.role : '';
  if (!PUBLIC_ROLES.includes(role)) {
    if (role === 'admin') {
      await audit.logSafe({ user: null, action: 'register.blocked', details: 'Blocked: someone tried to register an admin account.' });
    }
    throw badRequest('Choose a valid role.');
  }
  const phone = role === 'ngo' ? null : V.phone(b.phone, 'signup');
  const location = role === 'ngo' ? V.location(b.location) : null;
  const password = V.newPassword(b.password);

  if (await users.isTaken(username, name)) throw conflict(TAKEN, 'USERNAME_TAKEN');
  const passwordHash = await hashPassword(password);
  const status = role === 'ngo' ? 'pending' : 'active'; // NGOs wait for an admin
  const pushJobs = [];

  let userId;
  try {
    userId = await db.withTransaction(async (conn) => {
      const id = await users.create({ username, name, role, status, passwordHash, phone, location }, conn);
      await audit.log({ user: { id, name }, action: 'account.created', details: `Created a ${role} account` }, conn);
      if (role === 'ngo') {
        // Event: "an NGO needs admin verification" -> in-app bell + phone alert for every admin
        await notifications.toRole(conn, 'admin', { kind: 'ngo.pending', message: `${name} registered and is waiting to be verified.` });
        pushJobs.push({ role: 'admin', ...push.messages.ngoNeedsVerification({ id, name }) });
      }
      return id;
    });
  } catch (err) {
    if (err && err.code === 'ER_DUP_ENTRY') throw conflict(TAKEN, 'USERNAME_TAKEN'); // two people registered the same name at once
    throw err;
  }
  push.dispatch(pushJobs);

  const row = await users.findById(userId);
  setSessionCookie(req, res, await sessions.create(userId));
  res.status(201).json({ ok: true, user: serializeUser(row) });
};

/** POST /api/auth/login */
exports.login = async (req, res) => {
  const b = req.body || {};
  const username = V.username(b.username);
  const password = V.loginPassword(b.password);

  const attempt = throttle.beginLoginAttempt(username, req.ip || 'unknown'); // counted BEFORE checking
  const user = await users.findByUsername(username);
  const passwordOk = await verifyPassword(password, user ? user.password_hash : await dummyHash());
  if (!user || !password || !passwordOk) {
    if (user) await audit.logSafe({ user: null, action: 'login.failed', details: `Failed login for ${username}` });
    throw unauthorized('Wrong username or password.', 'BAD_CREDENTIALS');
  }

  throttle.loginSucceeded(attempt); // the password was right, so this is not a guessing attempt
  if (user.deactivated_at) {
    // An admin switched this account off. The reason is only told to someone who proved they own the account.
    await audit.logSafe({ user: null, action: 'login.blocked', details: `Blocked: sign-in to a deactivated account (${user.name})` });
    throw forbidden(
      'This account has been deactivated by an administrator.' +
        (user.deactivation_reason ? ` Reason: ${user.deactivation_reason}.` : '') +
        ' Please contact support.',
      'ACCOUNT_DEACTIVATED'
    );
  }
  await users.touchLogin(user.id);
  setSessionCookie(req, res, await sessions.create(user.id));
  await audit.logSafe({ user, action: 'login', details: 'Logged in' });
  res.json({ ok: true, user: serializeUser(user) });
};

/** POST /api/auth/logout  (works even if the session already ended) */
exports.logout = async (req, res) => {
  if (req.user) await audit.logSafe({ user: req.user, action: 'logout', details: 'Logged out' });
  const token = readSessionToken(req);
  if (token) await sessions.destroy(token);
  clearSessionCookie(req, res);
  res.json({ ok: true });
};

/** GET /api/auth/session : "am I logged in?" Always answers 200 (user is null when logged out), so the page can ask on every load without an error showing in the browser. */
exports.session = (req, res) => {
  if (!req.user && req.hadSessionCookie) clearSessionCookie(req, res); // forget a cookie whose session has ended
  res.json({ ok: true, user: req.user ? serializeUser(req.user) : null });
};

/** GET /api/auth/me */
exports.me = (req, res) => {
  res.json({ ok: true, user: serializeUser(req.user) });
};

/** POST /api/auth/ping  - the page sends this once a minute while the person is active, to keep the session alive */
exports.ping = (req, res) => {
  res.json({ ok: true });
};
