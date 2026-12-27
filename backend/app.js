'use strict';
/**
 * Builds the Express application: security headers, the /api routes, and the website files.
 * (server.js starts it. Keeping them apart makes the app easy to test.)
 */
const path = require('path');
const express = require('express');
const config = require('./config/env');
const { securityHeaders, noStore, cors, csrfGuard } = require('./middleware/security');
const { loadSession } = require('./middleware/auth');
const { rateLimit } = require('./middleware/rateLimit');
const { apiNotFound, errorHandler } = require('./middleware/errorHandler');
const routes = require('./routes');

const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag'); // API answers are never cached, so no ETags
  app.set('query parser', 'simple');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy); // so req.ip / req.secure are right behind a proxy

  app.use(securityHeaders());

  // ---- the API --------------------------------------------------------------
  app.use(
    '/api',
    noStore,
    cors,
    csrfGuard,
    express.json({ limit: '20kb' }),
    rateLimit({ windowMs: 60 * 1000, max: config.limits.apiPerMinute }),
    loadSession,
    routes,
    apiNotFound
  );

  // ---- the website (frontend/ folder) ---------------------------------------
  app.use(
    express.static(FRONTEND_DIR, {
      index: 'index.html',
      setHeaders(res, filePath) {
        // The service worker must always be re-checked so that updates reach phones quickly.
        if (path.basename(filePath) === 'sw.js') res.setHeader('Cache-Control', 'no-cache');
      },
    })
  );
  app.use((req, res) => res.status(404).type('text/plain').send('Not found'));

  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
