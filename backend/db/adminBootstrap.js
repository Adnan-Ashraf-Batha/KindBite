'use strict';
/**
 * Creates the FIRST administrator from environment variables, only when no admin exists yet.
 * This is for hosting platforms where you cannot open a terminal.
 * After the first start, delete ADMIN_PASSWORD from your environment variables.
 *
 * Admins can never be created through the public sign-up form.
 */
const config = require('../config/env');
const V = require('../utils/validators');
const users = require('../models/users');
const audit = require('../models/audit');
const { hashPassword } = require('../utils/passwords');

async function run(log = console) {
  const { username, password, name } = config.adminBootstrap;
  if (!username || !password) return false;
  if ((await users.adminCount()) > 0) return false; // an admin already exists: do nothing
  try {
    const u = V.username(username);
    const n = V.displayName(name || 'Platform Admin');
    const p = V.newPassword(password, 10);
    if (await users.isTaken(u, n)) throw new Error('that username or name is already used by another account');
    const id = await users.createAdmin({ username: u, name: n, passwordHash: await hashPassword(p) });
    await audit.logSafe({ user: { id, name: n }, action: 'admin.created', details: 'Administrator account created from environment settings' });
    log.warn(`[admin] Administrator "${u}" was created. Now REMOVE the ADMIN_PASSWORD setting from your environment variables.`);
    return true;
  } catch (err) {
    log.error(`[admin] ADMIN_USERNAME / ADMIN_PASSWORD were not used: ${err.message}`);
    return false;
  }
}

module.exports = { run };
