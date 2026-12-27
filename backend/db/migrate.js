'use strict';
/**
 * Applies the SQL files in database/migrations/ that have not been applied yet.
 *
 * SAFETY:
 *  - Each file runs once and is then recorded in the schema_migrations table.
 *  - The files only ADD things (CREATE ... IF NOT EXISTS, and guarded ALTERs that add a column only when it is
 *    missing, or make a column wider). Nothing is dropped, truncated or deleted.
 *  - A database lock stops two servers from migrating at the same time.
 *  - Running it again changes nothing.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mysql = require('mysql2/promise');
const { connectionOptions } = require('../config/database');

const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'database', 'migrations');
const LOCK_NAME = 'kindbite_migrations';

/** Line endings differ between Windows and Linux; ignore them so the checksum is stable. */
function readMigration(file) {
  const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8').replace(/\r\n/g, '\n');
  return { sql, checksum: crypto.createHash('sha256').update(sql).digest('hex') };
}

function listFiles() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d+_.+\.sql$/.test(f))
    .sort();
}

async function run(log = console) {
  const conn = await mysql.createConnection(connectionOptions({ multipleStatements: true }));
  const applied = [];
  try {
    await conn.query("SET time_zone = '+00:00'");
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 30) AS got', [LOCK_NAME]);
    if (Number(lock.got) !== 1) throw new Error('Another process is already running migrations. Wait a moment and try again.');

    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(100) NOT NULL,
      checksum CHAR(64) NOT NULL,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    const [rows] = await conn.query('SELECT version, checksum FROM schema_migrations');
    const done = new Map(rows.map((r) => [r.version, r.checksum]));

    for (const file of listFiles()) {
      const m = readMigration(file);
      if (done.has(file)) {
        if (done.get(file) !== m.checksum) {
          log.warn(`[db] ${file} was already applied but the file has changed since. It was NOT run again.`);
        }
        continue;
      }
      log.log(`[db] applying ${file} ...`);
      await conn.query(m.sql);
      await conn.query('INSERT INTO schema_migrations (version, checksum) VALUES (?, ?)', [file, m.checksum]);
      applied.push(file);
    }
    log.log(applied.length ? `[db] ${applied.length} migration(s) applied.` : '[db] database is up to date.');
  } finally {
    try {
      await conn.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]);
    } catch (e) {
      /* the lock disappears when the connection closes anyway */
    }
    await conn.end();
  }
  return applied;
}

/** Which migration files have not been applied yet (does not change anything). */
async function pending() {
  const conn = await mysql.createConnection(connectionOptions());
  try {
    let done = new Set();
    try {
      const [rows] = await conn.query('SELECT version FROM schema_migrations');
      done = new Set(rows.map((r) => r.version));
    } catch (e) {
      /* the table does not exist yet: everything is pending */
    }
    return listFiles().filter((f) => !done.has(f));
  } finally {
    await conn.end();
  }
}

module.exports = { run, pending, listFiles };
