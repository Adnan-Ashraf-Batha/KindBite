'use strict';
const express = require('express');
const wrap = require('../utils/asyncHandler');
const { requireAuth } = require('../middleware/auth');
const system = require('../controllers/system.controller');
const donation = require('../controllers/donation.controller');

/** Every /api address in one place. */
const router = express.Router();

router.get('/health', wrap(system.health));
router.get('/config', system.config);
router.get('/stats', requireAuth, wrap(system.stats));
router.get('/records', requireAuth, wrap(donation.records));

router.use('/auth', require('./auth.routes'));
router.use('/profile', require('./profile.routes'));
router.use('/donations', require('./donation.routes'));
router.use('/notifications', require('./notification.routes'));
router.use('/push', require('./push.routes'));
router.use('/reports', require('./report.routes'));
router.use('/admin', require('./admin.routes'));

module.exports = router;
