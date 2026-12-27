'use strict';
/**
 * MySQL connection (mysql2). One shared "pool" of connections is used by the whole app.
 *
 * Rules followed everywhere in the project:
 *  - SQL always uses ? placeholders; user input is NEVER pasted into SQL text.
 *  - All times are stored in UTC.
 */
const mysql = require('mysql2/promise');
const config = require('./env');

let pool = null;

/** Connection settings shared by the pool and the one-off migration connection. */
function connectionOptions(extra = {}) {
  const d = config.requireDb();
  const opts = {
    host: d.host,
    port: d.port,
    user: d.user,
    password: d.password,
    database: d.database,
    charset: 'utf8mb4',
    dateStrings: true, // dates come back as text "YYYY-MM-DD HH:MM:SS" (UTC); we convert them ourselves
    timezone: 'Z',
    connectTimeout: 10000,
    ...extra,
  };
  if (d.ssl) opts.ssl = d.ssl;
  if (d.allowPublicKeyRetrieval) opts.allowPublicKeyRetrieval = true;
  return opts;
}

/** Every new connection: use UTC and READ COMMITTED (predictable behaviour for short transactions). */
function prepareConnection(conn) {
  conn.query("SET time_zone = '+00:00'", () => {});
  conn.query('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED', () => {});
}

function getPool() {
  if (!pool) {
    pool = mysql.createPool(
      connectionOptions({
        waitForConnections: true,
        connectionLimit: config.dbPoolSize,
        queueLimit: 0,
        enableKeepAlive: true,
        keepAliveInitialDelay: 10000,
      })
    );
    (pool.pool || pool).on('connection', prepareConnection);
  }
  return pool;
}

/** undefined -> null and true/false -> 1/0, because the MySQL driver cannot send those directly. */
function clean(params) {
  return (params || []).map((p) => (p === undefined ? null : p === true ? 1 : p === false ? 0 : p));
}

/** Runs a SELECT and returns the rows. Pass `conn` to run inside a transaction. */
async function query(sql, params = [], conn = null) {
  const [rows] = await (conn || getPool()).execute(sql, clean(params));
  return rows;
}

/** Runs INSERT / UPDATE / DELETE and returns { affectedRows, insertId }. */
async function run(sql, params = [], conn = null) {
  const [result] = await (conn || getPool()).execute(sql, clean(params));
  return result;
}

/**
 * Runs `fn(conn)` inside a database transaction. If fn throws, everything is rolled back.
 * Use this whenever several changes must succeed or fail together.
 */
async function withTransaction(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch (_) {
      /* the original error is more useful */
    }
    throw err;
  } finally {
    conn.release();
  }
}

async function ping() {
  await query('SELECT 1 AS ok');
  return true;
}

async function close() {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end();
  }
}

module.exports = { getPool, query, run, withTransaction, ping, close, connectionOptions, prepareConnection };
