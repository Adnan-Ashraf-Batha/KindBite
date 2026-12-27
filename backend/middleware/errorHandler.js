'use strict';
const { AppError } = require('../utils/errors');

/** Anything under /api that no route matched. */
function apiNotFound(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', 'That address does not exist.'));
}

const DB_DOWN_CODES = ['ECONNREFUSED', 'PROTOCOL_CONNECTION_LOST', 'ETIMEDOUT', 'ENOTFOUND', 'ER_CON_COUNT_ERROR', 'EPIPE', 'ECONNRESET'];

/**
 * The only place that turns an error into a response, so every error looks the same:
 *   { "ok": false, "error": { "code": "...", "message": "..." } }
 * Real error details are written to the server log, never sent to the browser.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  let status = 500;
  let code = 'SERVER_ERROR';
  let message = 'Something went wrong on our side. Please try again.';

  if (err instanceof AppError) {
    status = err.status;
    code = err.code;
    message = err.message;
  } else if (err && err.type === 'entity.parse.failed') {
    status = 400;
    code = 'BAD_JSON';
    message = 'The request could not be read. Please try again.';
  } else if (err && err.type === 'entity.too.large') {
    status = 413;
    code = 'TOO_LARGE';
    message = 'That request is too large.';
  } else if (err && err.code === 'ER_DUP_ENTRY') {
    status = 409;
    code = 'CONFLICT';
    message = 'That already exists.';
  } else if (err && DB_DOWN_CODES.includes(err.code)) {
    status = 503;
    code = 'DB_UNAVAILABLE';
    message = 'The database is not reachable right now. Please try again in a moment.';
    console.error(`[error] database unavailable (${err.code}) on ${req.method} ${req.originalUrl}`);
  } else {
    console.error(`[error] ${req.method} ${req.originalUrl}:`, err && err.stack ? err.stack : err);
  }
  if (err && err.retryAfter) res.set('Retry-After', String(err.retryAfter));
  return res.status(status).json({ ok: false, error: { code, message } });
}

module.exports = { apiNotFound, errorHandler };
