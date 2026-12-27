'use strict';
const express = require('express');
const wrap = require('../utils/asyncHandler');
const config = require('../config/env');
const { requireAuth } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const push = require('../controllers/push.controller');

const router = express.Router();
// Each person may send themselves only a few test alerts per minute.
const testLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: config.push.testPerMinute,
  keyFn: (req) => 'u' + (req.user ? req.user.id : req.ip),
  message: 'Please wait a moment before sending another test alert.',
});
const subscribeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 60,
  keyFn: (req) => 'u' + (req.user ? req.user.id : req.ip),
  message: 'Too many changes to alert settings. Please try again later.',
});

router.get('/config', requireAuth, push.config);
router.post('/subscribe', requireAuth, subscribeLimiter, wrap(push.subscribe));
router.post('/unsubscribe', requireAuth, subscribeLimiter, wrap(push.unsubscribe));
router.post('/test', requireAuth, testLimiter, wrap(push.test));

module.exports = router;
