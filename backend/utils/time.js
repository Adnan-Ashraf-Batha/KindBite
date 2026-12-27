'use strict';
/**
 * All dates are stored in the database as UTC text like "2026-12-07 09:30:00".
 * These helpers convert between that format, JavaScript dates and ISO strings for the browser.
 */
const pad = (n) => String(n).padStart(2, '0');

function toSql(date = new Date()) {
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  );
}

const nowSql = () => toSql(new Date());
const addSecondsSql = (seconds, from = new Date()) => toSql(new Date(from.getTime() + seconds * 1000));

function fromSql(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const d = new Date(String(value).replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? null : d;
}

function toIso(value) {
  const d = fromSql(value);
  return d ? d.toISOString() : null;
}

/** MySQL TIME comes back as "18:00:00"; the app shows "18:00". */
const shortTime = (value) => (value ? String(value).slice(0, 5) : '');

module.exports = { toSql, nowSql, addSecondsSql, fromSql, toIso, shortTime };
