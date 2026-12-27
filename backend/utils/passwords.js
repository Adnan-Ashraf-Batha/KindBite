'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const config = require('../config/env');

/** Passwords are stored as salted bcrypt hashes. The plain password is never saved or logged. */
const hashPassword = (plain) => bcrypt.hash(plain, config.bcryptRounds);
const verifyPassword = (plain, hash) => bcrypt.compare(plain, hash);

/**
 * A real hash of a random value, used when the username does not exist, so that a wrong
 * username and a wrong password take the same time (this stops "does this user exist?" guessing).
 */
let dummy = null;
function dummyHash() {
  if (!dummy) dummy = bcrypt.hash(crypto.randomBytes(16).toString('hex'), config.bcryptRounds);
  return dummy;
}

module.exports = { hashPassword, verifyPassword, dummyHash };
