'use strict';
const express = require('express');
const wrap = require('../utils/asyncHandler');
const config = require('../config/env');
const { requireAuth } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const auth = require('../controllers/auth.controller');

const router = express.Router();
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: config.limits.registerPerHour,
  message: 'Too many accounts were created from this connection. Please try again later.',
});

router.post('/register', registerLimiter, wrap(auth.register));
router.post('/login', wrap(auth.login));
router.post('/logout', wrap(auth.logout));
router.get('/session', auth.session);
router.get('/me', requireAuth, auth.me);
router.post('/ping', requireAuth, auth.ping);

module.exports = router;
