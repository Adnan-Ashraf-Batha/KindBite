'use strict';
/**
 * KindBite server entry point:   npm start
 *
 * On start it: checks the database settings -> connects to MySQL -> applies new migrations ->
 * checks the tables -> creates the first admin if asked -> turns on phone alerts if configured -> listens.
 */
const config = require('./config/env');
const db = require('./config/database');
const push = require('./utils/push');
const sessions = require('./models/sessions');
const { dummyHash } = require('./utils/passwords');
const migrate = require('./db/migrate');
const schemaCheck = require('./db/schemaCheck');
const adminBootstrap = require('./db/adminBootstrap');
const { createApp } = require('./app');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The database may start a little after the app on some hosts, so try for about 30 seconds. */
async function waitForDatabase() {
  let lastError;
  for (let i = 1; i <= 15; i += 1) {
    try {
      await db.ping();
      return;
    } catch (err) {
      lastError = err;
      console.warn(`[db] cannot reach MySQL yet (${err.code || err.message}). Attempt ${i} of 15...`);
      await sleep(2000);
    }
  }
  throw new Error(`Could not connect to MySQL: ${lastError && (lastError.code || lastError.message)}. Check DATABASE_URL.`);
}

async function main() {
  console.log(`[kindbite] starting in ${config.nodeEnv} mode`);
  config.requireDb(); // fails here with a friendly message if no database is configured

  await waitForDatabase();
  console.log('[db] connected to MySQL');
  if (config.autoMigrate) await migrate.run(console);

  const problems = await schemaCheck.verify();
  if (problems.length) {
    problems.forEach((p) => console.error('[db] ' + p));
    throw new Error('The database is not ready. See the messages above.');
  }

  await adminBootstrap.run(console);
  push.init(console);
  await dummyHash(); // prepare once so the first login is not slower

  const app = createApp();
  const server = app.listen(config.port, config.host, () => {
    console.log(`[kindbite] listening on http://${config.host}:${config.port}`);
  });

  // Housekeeping: remove login sessions that can never be used again (only session rows).
  const cleanup = setInterval(() => {
    sessions.purgeExpired().catch((e) => console.error('[sessions] cleanup failed:', e.message));
  }, 60 * 60 * 1000);
  cleanup.unref();

  let closing = false;
  async function shutdown(signal) {
    if (closing) return;
    closing = true;
    console.log(`[kindbite] ${signal} received, shutting down...`);
    server.close(async () => {
      try {
        await Promise.race([push.whenIdle(), sleep(5000)]);
        await db.close();
      } finally {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(1), 10000).unref();
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => console.error('[kindbite] unhandled promise rejection:', reason));
process.on('uncaughtException', (err) => {
  console.error('[kindbite] fatal error:', err);
  process.exit(1);
});

main().catch((err) => {
  console.error('\n[kindbite] could not start: ' + err.message + '\n');
  process.exit(1);
});
