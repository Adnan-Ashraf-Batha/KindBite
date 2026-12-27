'use strict';
/**
 * Loads database/sample-data.sql: demo accounts and a few donations for TESTING ONLY.
 *   npm run seed:dev
 * Refuses to run when NODE_ENV=production, so demo accounts can never reach your live website.
 * Demo password for every demo account: Demo@2026
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../backend/config/env');
const { connectionOptions } = require('../backend/config/database');

async function main() {
  if (config.isProd) {
    throw new Error('Refusing to load demo data because NODE_ENV is "production". Set NODE_ENV=development in your local .env file.');
  }
  config.requireDb();
  const sql = fs.readFileSync(path.join(__dirname, '..', 'database', 'sample-data.sql'), 'utf8').replace(/\r\n/g, '\n');
  const conn = await mysql.createConnection(connectionOptions({ multipleStatements: true }));
  try {
    await conn.query("SET time_zone = '+00:00'");
    const [cols] = await conn.query("SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'is_demo'");
    if (!Number(cols[0].n)) throw new Error('The database structure is not up to date. Run "npm run db:migrate" first, then "npm run seed:dev".');
    await conn.query(sql);
    console.log('Demo data loaded. Log in with:  bakery / hope / dan / admin   (password: Demo@2026)');
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('\nFAILED: ' + err.message + '\n');
  process.exitCode = 1;
});
