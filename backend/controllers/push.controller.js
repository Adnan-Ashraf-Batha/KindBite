'use strict';
const push = require('../utils/push');
const audit = require('../models/audit');

/** GET /api/push/config : tells the browser whether alerts are available and gives it the VAPID public key. */
exports.config = (req, res) => {
  res.json({ ok: true, ...push.publicConfig() });
};

/** POST /api/push/subscribe { subscription } : saves this device for the logged-in user. */
exports.subscribe = async (req, res) => {
  const result = await push.saveSubscription(req.user, (req.body || {}).subscription);
  if (result.created) await audit.logSafe({ user: req.user, action: 'push.enabled', details: 'Turned on phone alerts for a device' });
  res.status(201).json({ ok: true, subscribed: true });
};

/** POST /api/push/unsubscribe { endpoint } : turns alerts off for this device (only if it is the caller's). */
exports.unsubscribe = async (req, res) => {
  const removed = await push.removeSubscription(req.user, (req.body || {}).endpoint);
  if (removed) await audit.logSafe({ user: req.user, action: 'push.disabled', details: 'Turned off phone alerts for a device' });
  res.json({ ok: true, removed });
};

/** POST /api/push/test : sends a test alert to the caller's OWN devices. */
exports.test = async (req, res) => {
  const result = await push.sendTest(req.user);
  res.json({ ok: true, sent: result.sent, failed: result.failed, removed: result.removed });
};
