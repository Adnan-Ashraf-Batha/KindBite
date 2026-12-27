'use strict';
/**
 *   npm run db:migrate   -> creates / updates the tables (safe: never deletes anything)
 *   npm run db:check     -> only reports what is missing; changes nothing
 */
const config = require('../backend/config/env');
const db = require('../backend/config/database');
const migrate = require('../backend/db/migrate');
const schemaCheck = require('../backend/db/schemaCheck');

async function main() {
  config.requireDb();
  const checkOnly = process.argv.includes('--check');
  if (checkOnly) {
    const pending = await migrate.pending();
    console.log(pending.length ? `Migrations not applied yet: ${pending.join(', ')}` : 'All migrations are applied.');
  } else {
    await migrate.run(console);
  }
  const problems = await schemaCheck.verify();
  if (problems.length) {
    problems.forEach((p) => console.error('PROBLEM: ' + p));
    process.exitCode = 1;
  } else {
    console.log('Database structure looks correct.');
  }
}

main()
  .catch((err) => {
    console.error('\nFAILED: ' + err.message + '\n');
    process.exitCode = 1;
  })
  .finally(() => db.close());
