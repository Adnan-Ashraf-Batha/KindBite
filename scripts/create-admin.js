'use strict';
/**
 * Creates an administrator (the ONLY way to make one; the website cannot).
 *
 *   npm run admin:create                       -> asks you for the details
 *   ADMIN_USERNAME=... ADMIN_PASSWORD=... npm run admin:create   -> no questions (for scripts)
 *   npm run admin:create -- --reset-password   -> sets a new password for an existing admin
 */
const readline = require('readline');
const config = require('../backend/config/env');
const db = require('../backend/config/database');
const V = require('../backend/utils/validators');
const users = require('../backend/models/users');
const audit = require('../backend/models/audit');
const { hashPassword } = require('../backend/utils/passwords');

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      process.stdout.write(question);
      rl.stdoutMuted = true;
      rl._writeToOutput = function writeMuted(text) {
        if (!rl.stdoutMuted) rl.output.write(text);
      };
      rl.question('', (answer) => {
        rl.close();
        process.stdout.write('\n');
        resolve(answer);
      });
    } else {
      rl.question(question, (answer) => {
        rl.close();
        resolve(answer);
      });
    }
  });
}

async function main() {
  config.requireDb();
  const reset = process.argv.includes('--reset-password');
  const interactive = process.stdin.isTTY && !(process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD);

  let username = process.env.ADMIN_USERNAME;
  let password = process.env.ADMIN_PASSWORD;
  let name = process.env.ADMIN_NAME || 'Platform Admin';
  if (interactive) {
    username = await ask('Admin username (3-20 letters, numbers, underscore): ');
    if (!reset) name = (await ask('Display name [Platform Admin]: ')) || 'Platform Admin';
    password = await ask('Password (10+ characters, with a letter and a number): ', true);
    const again = await ask('Type the password again: ', true);
    if (password !== again) throw new Error('The two passwords are different.');
  }
  username = V.username(username);
  password = V.newPassword(password, 10);

  const existing = await users.findByUsername(username);
  if (reset) {
    if (!existing || existing.role !== 'admin') throw new Error(`There is no admin called "${username}".`);
    await users.setPassword(existing.id, await hashPassword(password));
    await audit.logSafe({ user: existing, action: 'admin.password_reset', details: 'Administrator password was reset from the command line' });
    console.log(`Password updated for admin "${username}".`);
    return;
  }
  name = V.displayName(name);
  if (existing || (await users.isTaken(username, name))) throw new Error('That username or display name is already used.');
  const id = await users.createAdmin({ username, name, passwordHash: await hashPassword(password) });
  await audit.logSafe({ user: { id, name }, action: 'admin.created', details: 'Administrator account created from the command line' });
  console.log(`Administrator "${username}" created. You can log in on the website now.`);
}

main()
  .catch((err) => {
    console.error('\nFAILED: ' + err.message + '\n');
    process.exitCode = 1;
  })
  .finally(() => db.close());
