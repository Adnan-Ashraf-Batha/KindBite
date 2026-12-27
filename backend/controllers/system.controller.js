'use strict';
const config = require('../config/env');
const db = require('../config/database');
const donations = require('../models/donations');
const push = require('../utils/push');

/** GET /api/health : hosting platforms and you can use this to see if the app and database are up. */
exports.health = async (req, res) => {
  try {
    await db.ping();
    res.json({ ok: true, status: 'up', database: 'up', time: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({ ok: false, status: 'degraded', database: 'down', error: { code: 'DB_DOWN', message: 'The database is not reachable.' } });
  }
};

/** GET /api/config : the few public settings the web page needs before login. */
exports.config = (req, res) => {
  res.json({ ok: true, demoHint: config.demoMode, sessionIdleMinutes: config.session.idleMinutes, push: push.isReady() });
};

/** GET /api/stats : the three numbers at the top of each dashboard. Counts only, nothing private. */
exports.stats = async (req, res) => {
  res.json({ ok: true, stats: await donations.stats() });
};
