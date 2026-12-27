'use strict';
/** An error that is safe to show to the user (it carries an HTTP status and a friendly message). */
class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

const badRequest = (message, code = 'VALIDATION_ERROR') => new AppError(400, code, message);
const unauthorized = (message = 'Log in first.', code = 'AUTH_REQUIRED') => new AppError(401, code, message);
const forbidden = (message = 'Your account cannot do that.', code = 'FORBIDDEN') => new AppError(403, code, message);
const notFound = (message = 'That item was not found.', code = 'NOT_FOUND') => new AppError(404, code, message);
const conflict = (message, code = 'CONFLICT') => new AppError(409, code, message);
const unavailable = (message, code = 'UNAVAILABLE') => new AppError(503, code, message);
function tooMany(message, retryAfterSeconds) {
  const e = new AppError(429, 'RATE_LIMITED', message);
  e.retryAfter = retryAfterSeconds;
  return e;
}

module.exports = { AppError, badRequest, unauthorized, forbidden, notFound, conflict, unavailable, tooMany };
