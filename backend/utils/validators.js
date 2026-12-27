'use strict';
/**
 * Every value that comes from the browser is checked here before it reaches the database.
 * The rules and messages copy the ones in the original KindBite frontend, so users see
 * the same wording whether the check happens in the browser or on the server.
 */
const { badRequest } = require('./errors');

const str = (v) => (typeof v === 'string' ? v : '');
const collapse = (s) => s.replace(/\s+/g, ' ').trim();
const hasAngle = (s) => /[<>]/.test(s);
const hasControl = (s) => /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s);

function username(v) {
  const u = str(v).trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(u)) throw badRequest('Username: 3 to 20 letters, numbers or underscores.');
  return u;
}

function displayName(v) {
  const n = collapse(str(v));
  if (n.length < 2 || n.length > 40 || hasAngle(n) || hasControl(n)) {
    throw badRequest('Enter a name of 2 to 40 characters without < or >.');
  }
  return n;
}

/** Password rule for NEW passwords: 8+ characters with a letter and a number (bcrypt only reads 72 bytes). */
function newPassword(v, minLength = 8) {
  const p = typeof v === 'string' ? v : '';
  if (p.length < minLength || !/[a-z]/i.test(p) || !/[0-9]/.test(p)) {
    throw badRequest(
      minLength > 8
        ? `Password needs ${minLength} or more characters with a letter and a number.`
        : 'Password needs 8 or more characters with a letter and a number.'
    );
  }
  if (p.length > 64 || Buffer.byteLength(p, 'utf8') > 72) throw badRequest('Password is too long (64 characters at most).');
  return p;
}

/** For logging in we only make sure it is a sensible string; the hash comparison decides the rest. */
function loginPassword(v) {
  const p = typeof v === 'string' ? v : '';
  if (!p || p.length > 200) return '';
  return p;
}

function phone(v, context = 'signup') {
  const p = str(v).replace(/[\s().-]/g, '');
  if (!/^\+?\d{7,15}$/.test(p)) {
    throw badRequest(
      context === 'signup'
        ? 'Enter a valid phone number (7 to 15 digits) so people on a delivery can reach you.'
        : 'Enter a valid phone number (7 to 15 digits).'
    );
  }
  return p;
}

/** NGO location: street address, area, city and a 6-digit PIN code. */
function location(o) {
  const src = o && typeof o === 'object' ? o : {};
  const l = {
    address: collapse(str(src.address)),
    area: collapse(str(src.area)),
    city: collapse(str(src.city)),
    pin: str(src.pin).replace(/\s/g, ''),
  };
  if ([l.address, l.area, l.city].some((x) => hasAngle(x) || hasControl(x))) {
    throw badRequest('Address fields cannot contain < or >.');
  }
  if (l.address.length < 5 || l.address.length > 100) throw badRequest('Enter the street address (5 to 100 characters).');
  if (l.area.length < 2 || l.area.length > 50) throw badRequest('Enter the area or locality (2 to 50 characters).');
  if (l.city.length < 2 || l.city.length > 40) throw badRequest('Enter the city (2 to 40 characters).');
  if (!/^[1-9]\d{5}$/.test(l.pin)) throw badRequest('Enter a valid 6-digit PIN code.');
  return l;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A food donation listing. The donor's name comes from their account, never from the form. */
function donation(body) {
  const b = body && typeof body === 'object' ? body : {};
  const food = collapse(str(b.food));
  const pickupLocation = collapse(str(b.pickupLocation));
  const raw = typeof b.portions === 'string' ? b.portions.trim() : b.portions;
  const portions = typeof raw === 'string' && raw !== '' ? Number(raw) : raw;
  if (!food || !pickupLocation || !Number.isInteger(portions) || portions < 1 || portions > 5000) {
    throw badRequest('Add your business name, food type, portions (up to 5000) and pickup location.');
  }
  if (food.length > 60) throw badRequest('Food type can be at most 60 characters.');
  if (pickupLocation.length > 80) throw badRequest('Pickup location can be at most 80 characters.');
  if (hasAngle(food) || hasAngle(pickupLocation) || hasControl(food) || hasControl(pickupLocation)) {
    throw badRequest('Food type and pickup location cannot contain < or >.');
  }
  const from = str(b.availableFrom).trim();
  const until = str(b.availableUntil).trim();
  if (!TIME_RE.test(from) || !TIME_RE.test(until)) throw badRequest('Choose the pickup start and end times.');
  if (from >= until) throw badRequest('The pickup window must end after it starts.');
  const availableDate = pickupDate(b.availableDate);
  if (b.foodSafetyConfirmed !== true) throw badRequest('Confirm the food safety statement first.');
  return { food, portions, pickupLocation, availableDate, availableFrom: from + ':00', availableUntil: until + ':00' };
}

/**
 * The pickup day ("YYYY-MM-DD"), or null when none was sent. The limits allow for time zones: the donor's "today"
 * can still be "yesterday" for a server that keeps time in UTC.
 */
function pickupDate(value) {
  const s = str(value).trim();
  if (!s) return null;
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(s + 'T00:00:00Z') : NaN;
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s) throw badRequest('Choose a valid pickup date.');
  const today = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  if (t < today - 86400000) throw badRequest('Choose a pickup date that is today or later.');
  if (t > today + 31 * 86400000) throw badRequest('Choose a pickup date within the next 30 days.');
  return s;
}

/** A database id from the web address (/api/donations/12/request). */
function id(v) {
  const s = String(v === undefined ? '' : v);
  if (!/^[1-9]\d{0,14}$/.test(s)) throw badRequest('That item was not found.', 'NOT_FOUND');
  return Number(s);
}

/** The 4-digit handover code typed by the volunteer. Anything else counts as a wrong code. */
const handoverCode = (v) => (typeof v === 'string' && /^\d{4}$/.test(v.trim()) ? v.trim() : '');

function limit(v, fallback, max) {
  const n = Number(Array.isArray(v) ? v[0] : v);
  if (!Number.isInteger(n) || n < 1) return fallback;
  return Math.min(n, max);
}

/** Search box text: trimmed, shortened and without control characters. */
const searchText = (v) => collapse(str(Array.isArray(v) ? v[0] : v)).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 60);

/** Makes %, _ and ! in a search word harmless inside LIKE ... ESCAPE '!' */
const escapeLike = (s) => s.replace(/[!%_]/g, (c) => '!' + c);

/* ------------------------------------------------------------------ admin dashboard and reports */

/** Control characters become spaces, runs of spaces collapse. (Same cleaning the admin screens always used.) */
const cleanText = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * A piece of written text (a reason, a note) typed by an admin or a reporter.
 * min 0 means "optional". The wording of the messages is the wording of the admin screens.
 */
function writtenText(body, key, min, max, what) {
  const v = body && typeof body[key] === 'string' ? cleanText(body[key]) : '';
  if (v.length < min) throw badRequest(min > 1 ? `Add ${what} of at least ${min} characters.` : `Add ${what}.`);
  if (v.length > max) throw badRequest(`Keep ${what} under ${max} characters.`);
  return v;
}

/** Sensitive admin actions must say "confirmed: true" (the screens only send it after the confirmation dialog). */
function confirmed(body) {
  if (!body || typeof body !== 'object' || body.confirmed !== true) {
    throw badRequest('This action needs confirmation first.', 'CONFIRM_REQUIRED');
  }
}

/** One of a fixed list of keys (for example the reason a listing is removed). Returns '' if it is not one of them. */
const oneOf = (v, allowed) => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(allowed, v) ? v : '');

/** A filter value from the web address (?status=pending): a short plain word, or ''. */
const filterWord = (v) => {
  const s = str(Array.isArray(v) ? v[0] : v).trim().toLowerCase();
  return /^[a-z]{1,20}$/.test(s) ? s : '';
};

/* ------------------------------------------------------------------ push subscriptions */

/** Push services that browsers use. The server only ever sends to these hosts (protection against SSRF). */
const PUSH_HOSTS_EXACT = ['fcm.googleapis.com', 'android.googleapis.com', 'web.push.apple.com', 'updates.push.services.mozilla.com'];
const PUSH_HOSTS_SUFFIX = ['.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'];
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];

function pushHostAllowed(hostname, extraHosts = []) {
  const h = hostname.toLowerCase();
  if (PUSH_HOSTS_EXACT.includes(h)) return true;
  if (PUSH_HOSTS_SUFFIX.some((s) => h.endsWith(s))) return true;
  return extraHosts.some((x) => (x.startsWith('.') ? h.endsWith(x) : h === x));
}

function b64urlToBytes(v) {
  const s = str(v).trim().replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  if (!s || !/^[A-Za-z0-9_-]+$/.test(s)) return null;
  return Buffer.from(s, 'base64url');
}

/**
 * Checks a browser PushSubscription and returns { endpoint, p256dh, auth } in a clean form.
 * Rejects anything that is not a normal https address of a known push service.
 */
function pushSubscription(input, { extraHosts = [], allowInsecure = false } = {}) {
  const bad = () => badRequest('That alert address is not valid. Please try turning alerts on again.', 'BAD_SUBSCRIPTION');
  const sub = input && typeof input === 'object' ? input : null;
  if (!sub || typeof sub.endpoint !== 'string' || !sub.keys || typeof sub.keys !== 'object') throw bad();
  const endpoint = sub.endpoint.trim();
  if (endpoint.length < 20 || endpoint.length > 2048) throw bad();
  let u;
  try {
    u = new URL(endpoint);
  } catch (e) {
    throw bad();
  }
  if (u.username || u.password || u.hash) throw bad();
  const local = LOCAL_HOSTS.includes(u.hostname.replace(/^\[|\]$/g, ''));
  if (allowInsecure && local) {
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw bad();
  } else {
    if (u.protocol !== 'https:') throw bad();
    if (u.port && u.port !== '443') throw bad();
    if (!pushHostAllowed(u.hostname, extraHosts)) {
      throw badRequest('This browser uses a push service that is not allowed on this server.', 'PUSH_HOST_NOT_ALLOWED');
    }
  }
  const p256 = b64urlToBytes(sub.keys.p256dh);
  const auth = b64urlToBytes(sub.keys.auth);
  if (!p256 || p256.length !== 65 || p256[0] !== 4) throw bad();
  if (!auth || auth.length < 16 || auth.length > 32) throw bad();
  return { endpoint, p256dh: p256.toString('base64url'), auth: auth.toString('base64url') };
}

module.exports = {
  username,
  displayName,
  newPassword,
  loginPassword,
  phone,
  location,
  donation,
  id,
  handoverCode,
  limit,
  searchText,
  escapeLike,
  cleanText,
  writtenText,
  confirmed,
  oneOf,
  filterWord,
  pushSubscription,
  pushHostAllowed,
};
