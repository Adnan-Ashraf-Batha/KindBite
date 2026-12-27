'use strict';
const helmet = require('helmet');
const config = require('../config/env');
const { AppError } = require('../utils/errors');

/**
 * Security headers (Helmet) with an explicit Content-Security-Policy.
 * "script-src 'self'" means the browser refuses any script that is not one of our own files,
 * which blocks injected scripts. The service worker (sw.js) and the web app manifest are allowed.
 */
function securityHeaders() {
  const directives = {
    'default-src': ["'self'"],
    'base-uri': ["'self'"],
    'script-src': ["'self'"],
    'script-src-attr': ["'none'"],
    'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
    'img-src': ["'self'", 'data:'],
    'connect-src': ["'self'"],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  if (config.isProd) directives['upgrade-insecure-requests'] = [];
  return helmet({
    contentSecurityPolicy: { useDefaults: false, directives },
    crossOriginEmbedderPolicy: false,
    frameguard: { action: 'deny' },
  });
}

/** API answers are private: browsers and proxies must never store them. */
function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  res.set('Pragma', 'no-cache');
  next();
}

/** Cross-origin access is OFF unless you list your own website addresses in CORS_ORIGINS. */
function cors(req, res, next) {
  const origin = req.get('origin');
  if (origin && config.corsOrigins.includes(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Credentials', 'true');
    res.set('Access-Control-Allow-Headers', 'Content-Type, X-KB-Background');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.set('Access-Control-Max-Age', '600');
    res.append('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  return next();
}

/**
 * Protection against CSRF (another website secretly making your browser call our API):
 *  1. the session cookie is SameSite=Strict,
 *  2. browsers label every request with Sec-Fetch-Site; anything that is not same-origin is refused,
 *  3. every change request must be JSON, which other websites cannot send without our permission.
 */
function csrfGuard(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const origin = req.get('origin');
  const site = req.get('sec-fetch-site');
  const allowedOrigin = origin && config.corsOrigins.includes(origin);
  if (site && site !== 'same-origin' && site !== 'none' && !allowedOrigin) {
    return next(new AppError(403, 'CROSS_SITE_BLOCKED', 'This request was blocked for your safety.'));
  }
  if (!site && origin && config.corsOrigins.length && !allowedOrigin) {
    let sameHost = false;
    try {
      sameHost = new URL(origin).host === req.get('host');
    } catch (e) {
      /* not a URL: treated as different */
    }
    if (!sameHost) return next(new AppError(403, 'CROSS_SITE_BLOCKED', 'This request was blocked for your safety.'));
  }
  if (!/^application\/json\b/i.test(req.get('content-type') || '')) {
    return next(new AppError(415, 'JSON_REQUIRED', 'Requests must be sent as JSON.'));
  }
  return next();
}

module.exports = { securityHeaders, noStore, cors, csrfGuard };
