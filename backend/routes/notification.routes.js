'use strict';
const express = require('express');
const wrap = require('../utils/asyncHandler');
const { requireAuth } = require('../middleware/auth');
const notification = require('../controllers/notification.controller');

const router = express.Router();
router.get('/', requireAuth, wrap(notification.list));
router.post('/read', requireAuth, wrap(notification.markRead));

module.exports = router;
