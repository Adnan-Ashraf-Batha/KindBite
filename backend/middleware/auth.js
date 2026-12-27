'use strict';
/**
 * Login sessions. The browser keeps ONE cookie (kb_sid) holding a random secret token.
 * The cookie is HttpOnly (JavaScript cannot read it), SameSite=Strict (other websites
 * cannot use it) and Secure on https. The server stores only a hash of the token.
 */
const config = require('../config/env');
const sessions = require('../models/sessions');
const audit = require('../models/audit');
const { unauthorized, forbidden } = require('../utils/errors');

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch (e) {
        return null;
      }
    }
  }
  return null;
}

const readSessionToken = (req) => readCookie(req, config.session.cookieName);

function cookieOptions(req) {
  let secure = config.cookieSecure === 'true' ? true : config.cookieSecure === 'false' ? false : Boolean(req.secure);
  if (config.cookieSameSite === 'none') secure = true; // browsers require Secure with SameSite=None
  return { httpOnly: true, sameSite: config.cookieSameSite, secure, path: '/' };
}

const setSessionCookie = (req, res, token) => res.cookie(config.session.cookieName, token, cookieOptions(req));
const clearSessionCookie = (req, res) => res.clearCookie(config.session.cookieName, cookieOptions(req));

/**
 * Runs on every /api request. If the cookie holds a live session, req.user is filled in.
 * Requests marked "X-KB-Background: 1" (the automatic refresh every 30 seconds) do NOT
 * count as activity, so an unattended screen still logs out after the idle time.
 */
async function loadSession(req, res, next) {
  try {
    req.user = null;
    req.sessionId = null;
    req.hadSessionCookie = false;
    const token = readSessionToken(req);
    if (!token) return next();
    req.hadSessionCookie = true;
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return next();
    const row = await sessions.find(token);
    if (row && row.deactivated_at) {
      // An admin switched this account off: the session ends now, and the reply says why.
      await sessions.destroy(token);
      req.accountOff = true;
    } else if (row) {
      req.user = row;
      req.sessionId = row.session_id;
      if (req.get('x-kb-background') !== '1') await sessions.touch(row.session_id);
    }
    next();
  } catch (err) {
    next(err);
  }
}

function requireAuth(req, res, next) {
  if (req.user) return next();
  if (req.accountOff) {
    clearSessionCookie(req, res);
    return next(unauthorized('This account has been deactivated by an administrator. Please contact support.', 'ACCOUNT_DEACTIVATED'));
  }
  if (req.hadSessionCookie) {
    clearSessionCookie(req, res);
    return next(unauthorized('Your session has ended. Please log in again.', 'SESSION_EXPIRED'));
  }
  return next(unauthorized('Log in first.', 'AUTH_REQUIRED'));
}

/** Only the listed roles may continue. Blocked attempts are written to the audit log. */
function requireRole(...roles) {
  return (req, res, next) => {
    requireAuth(req, res, async (err) => {
      if (err) return next(err);
      if (roles.includes(req.user.role)) return next();
      await audit.logSafe({
        user: req.user,
        action: 'access.blocked',
        details: `Blocked: ${req.method} ${req.baseUrl}${req.path} (${req.user.role} account)`,
      });
      return next(forbidden('Your account cannot do that.'));
    });
  };
}

module.exports = { readSessionToken, setSessionCookie, clearSessionCookie, loadSession, requireAuth, requireRole };
