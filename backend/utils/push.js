'use strict';
/**
 * Web Push (phone alerts that work even when KindBite is closed).
 *
 * How it works, in simple steps:
 *  1. The browser gives the user a private "alert address" (a push subscription).
 *  2. We save it ENCRYPTED in MySQL, tied to that user (utils/secretBox.js).
 *  3. When something happens (for example an NGO requests food) a controller calls
 *     dispatch([...]) AFTER the database change is saved, naming exactly who should be told.
 *  4. This file decrypts those users' addresses and sends the message with the "web-push"
 *     library, signed with our VAPID keys. The phone's push service wakes the browser,
 *     which runs frontend/sw.js and shows the alert.
 *
 * Sending never blocks the web request and never throws: a push problem must not break a delivery.
 */
const config = require('../config/env');
const subs = require('../models/pushSubscriptions');
const secretBox = require('./secretBox');
const messages = require('./pushMessages');
const { sha256Hex } = require('./crypto');
const { pushSubscription: validateSubscription } = require('./validators');
const { badRequest, unavailable } = require('./errors');

let webpush = null;
let boxKey = null;
let ready = false;
const inflight = new Set();
const MAX_FAILURES_BEFORE_DELETE = 10;

/** Call once when the server starts. Returns true if push is ON. */
function init(log = console) {
  ready = false;
  if (!config.push.enabled) {
    log.warn(`[push] Phone alerts are OFF. ${config.push.problem}`);
    return false;
  }
  try {
    webpush = require('web-push');
    webpush.setVapidDetails(config.push.subject, config.push.publicKey, config.push.privateKey);
    boxKey = secretBox.deriveKey(config.push.privateKey);
    ready = true;
    log.log('[push] Phone alerts are ON (VAPID keys loaded).');
  } catch (err) {
    log.error('[push] Phone alerts could not start: ' + err.message);
  }
  return ready;
}

const isReady = () => ready;

/** What the browser needs to subscribe. The public key is not a secret. */
function publicConfig() {
  return ready ? { enabled: true, publicKey: config.push.publicKey } : { enabled: false, publicKey: null };
}

/** Cleans a message so it is short and plain text (the service worker shows it as text, never as HTML). */
function cut(text, max) {
  const s = String(text == null ? '' : text).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}

function buildPayload(m) {
  return {
    title: cut(m.title, 60) || 'KindBite',
    body: cut(m.body, 140),
    tab: m.tab || null,
    kind: m.kind || 'info',
    tag: cut(m.tag || 'kindbite', 40),
    url: '/?push=1' + (m.tab ? '&tab=' + encodeURIComponent(m.tab) : ''),
    ts: Date.now(),
  };
}

/* ------------------------------------------------------------------ saving devices */

/** Saves (or refreshes) a device. Returns { created } so callers can tell a new device from a refresh. */
async function saveSubscription(user, input) {
  if (!ready) throw unavailable('Phone alerts are not set up on this server yet.', 'PUSH_DISABLED');
  const v = validateSubscription(input, {
    extraHosts: config.push.extraEndpointHosts,
    allowInsecure: config.push.allowInsecureEndpoints,
  });
  const endpointHash = sha256Hex(v.endpoint);
  const subEnc = secretBox.seal(boxKey, JSON.stringify({ endpoint: v.endpoint, p256dh: v.p256dh, auth: v.auth }), endpointHash);
  return subs.save({
    userId: user.id,
    endpointHash,
    endpointHost: new URL(v.endpoint).hostname.slice(0, 100),
    subEnc,
    maxPerUser: config.push.maxPerUser,
  });
}

/** Turns alerts off for one device of this user. Safe to call when push is not configured. */
async function removeSubscription(user, endpoint) {
  if (typeof endpoint !== 'string' || endpoint.trim().length < 20 || endpoint.length > 2048) {
    throw badRequest('That alert address is not valid.', 'BAD_SUBSCRIPTION');
  }
  return subs.removeForUser(user.id, sha256Hex(endpoint.trim()));
}

/* ------------------------------------------------------------------ sending */

async function runPool(items, limit, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      try {
        await fn(item);
      } catch (err) {
        console.error('[push] unexpected error:', err.message);
      }
    }
  });
  await Promise.all(workers);
}

/** Sends one message to one saved device. Returns "ok", "removed" or "failed". */
async function sendOne(row, body, options) {
  let sub;
  try {
    sub = JSON.parse(secretBox.open(boxKey, row.sub_enc, row.endpoint_hash));
  } catch (err) {
    // Cannot be decrypted (the VAPID keys were changed, or the row was edited): it can never work again.
    await subs.removeById(row.id);
    return 'removed';
  }
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, body, options);
    if (Number(row.failure_count) > 0) await subs.recordSuccess(row.id);
    return 'ok';
  } catch (err) {
    const status = err && err.statusCode;
    if (status === 404 || status === 410) {
      // The phone says this address no longer exists (app uninstalled, permission removed...).
      await subs.removeById(row.id);
      return 'removed';
    }
    const failures = await subs.recordFailure(row.id);
    if (failures >= MAX_FAILURES_BEFORE_DELETE) await subs.removeById(row.id);
    let host = 'unknown';
    try {
      host = new URL(sub.endpoint).hostname;
    } catch (e) {
      /* keep "unknown" */
    }
    console.error(`[push] delivery to ${host} failed (${status || (err && err.code) || 'network error'})`);
    return 'failed';
  }
}

/**
 * job = { userIds: [..] } or { role: 'volunteer', exceptUserIds: [..] }, plus message fields from pushMessages.js.
 * Returns how many devices were reached.
 */
async function sendJobs(jobs) {
  const total = { sent: 0, removed: 0, failed: 0 };
  for (const job of jobs) {
    let rows = job.role ? await subs.listForRole(job.role) : await subs.listForUsers(job.userIds);
    if (job.exceptUserIds && job.exceptUserIds.length) {
      const skip = new Set(job.exceptUserIds.map(Number));
      rows = rows.filter((r) => !skip.has(Number(r.user_id)));
    }
    if (!rows.length) continue;
    const body = JSON.stringify(buildPayload(job));
    const options = { TTL: job.ttl || 3600, urgency: job.urgency || 'normal', timeout: config.push.timeoutMs };
    await runPool(rows, config.push.sendConcurrency, async (row) => {
      const r = await sendOne(row, body, options);
      if (r === 'ok') total.sent += 1;
      else if (r === 'removed') total.removed += 1;
      else total.failed += 1;
    });
  }
  return total;
}

/**
 * Fire-and-forget: call this AFTER the database transaction has been committed.
 * The returned promise never rejects (tests and shutdown may await it).
 */
function dispatch(jobs) {
  const list = (jobs || []).filter(Boolean);
  if (!ready || !list.length) return Promise.resolve({ sent: 0, removed: 0, failed: 0 });
  const p = sendJobs(list)
    .catch((err) => {
      console.error('[push] could not send alerts:', err.message);
      return { sent: 0, removed: 0, failed: 0 };
    })
    .finally(() => inflight.delete(p));
  inflight.add(p);
  return p;
}

/** Sends a test alert to the logged-in user's own devices only. */
async function sendTest(user) {
  if (!ready) throw unavailable('Phone alerts are not set up on this server yet.', 'PUSH_DISABLED');
  return sendJobs([{ userIds: [user.id], ...messages.test() }]);
}

/** Resolves when every alert that is currently being sent has finished (used on shutdown and in tests). */
const whenIdle = () => Promise.all([...inflight]);

module.exports = { init, isReady, publicConfig, saveSubscription, removeSubscription, dispatch, sendTest, whenIdle, messages, buildPayload };
