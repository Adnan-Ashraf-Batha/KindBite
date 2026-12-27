'use strict';
const V = require('../utils/validators');
const users = require('../models/users');
const audit = require('../models/audit');
const { serializeUser } = require('../utils/serializers');

/** PUT /api/profile/phone  (donors and volunteers) */
exports.updatePhone = async (req, res) => {
  const phone = V.phone((req.body || {}).phone, 'profile');
  await users.setPhone(req.user.id, phone);
  await audit.logSafe({ user: req.user, action: 'profile.phone', details: 'Updated contact number' });
  res.json({ ok: true, user: serializeUser(await users.findById(req.user.id)) });
};

/** PUT /api/profile/location  (NGOs) */
exports.updateLocation = async (req, res) => {
  const location = V.location((req.body || {}).location || req.body);
  await users.setLocation(req.user.id, location);
  await audit.logSafe({ user: req.user, action: 'profile.location', details: 'Updated organisation location' });
  res.json({ ok: true, user: serializeUser(await users.findById(req.user.id)) });
};
