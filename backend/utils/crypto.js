'use strict';
const crypto = require('crypto');

/** Random login token for the cookie (256 bits). Only its SHA-256 hash is stored in the database. */
const newSessionToken = () => crypto.randomBytes(32).toString('base64url');
const sha256Hex = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');

/** Random 4-digit handover code from the operating system's secure random generator (1000 to 9999). */
const newHandoverCode = () => String(crypto.randomInt(1000, 10000));

/** Compares two strings in constant time so the answer cannot be guessed from how long it takes. */
function safeEqual(a, b) {
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  if (A.length !== B.length) return false;
  return crypto.timingSafeEqual(A, B);
}

module.exports = { newSessionToken, sha256Hex, newHandoverCode, safeEqual };
