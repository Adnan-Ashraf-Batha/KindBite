'use strict';
const V = require('../utils/validators');
const notifications = require('../models/notifications');
const { serializeNotification } = require('../utils/serializers');

/** GET /api/notifications?limit=8 : the bell. Always the logged-in person's own notifications. */
exports.list = async (req, res) => {
  const limit = V.limit(req.query.limit, 8, 50);
  const [rows, unread] = await Promise.all([notifications.listForUser(req.user.id, limit), notifications.unreadCount(req.user.id)]);
  res.json({ ok: true, notifications: rows.map(serializeNotification), unread });
};

/** POST /api/notifications/read : marks everything as read (the badge goes away on all devices). */
exports.markRead = async (req, res) => {
  await notifications.markAllRead(req.user.id);
  res.json({ ok: true });
};
