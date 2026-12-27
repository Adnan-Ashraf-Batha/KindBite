'use strict';
const { tooMany } = require('../utils/errors');

/**
 * A small "N requests per time window" limiter (kept in memory).
 * keyFn decides who is counted: by default the visitor's IP address.
 */
function rateLimit({ windowMs, max, message = 'Too many requests. Please slow down and try again shortly.', keyFn }) {
  const hits = new Map();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, e] of hits) if (e.reset <= now) hits.delete(k);
  }, Math.min(windowMs, 60000));
  if (timer.unref) timer.unref();

  return (req, res, next) => {
    const key = keyFn ? keyFn(req) : req.ip || 'unknown';
    const now = Date.now();
    let e = hits.get(key);
    if (!e || e.reset <= now) {
      e = { count: 0, reset: now + windowMs };
      hits.set(key, e);
    }
    e.count += 1;
    if (e.count > max) {
      const wait = Math.max(1, Math.ceil((e.reset - now) / 1000));
      return next(tooMany(message, wait));
    }
    return next();
  };
}

module.exports = { rateLimit };
