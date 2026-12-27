'use strict';
const express = require('express');
const wrap = require('../utils/asyncHandler');
const { requireRole } = require('../middleware/auth');
const profile = require('../controllers/profile.controller');

const router = express.Router();
router.put('/phone', requireRole('donor', 'volunteer'), wrap(profile.updatePhone));
router.put('/location', requireRole('ngo'), wrap(profile.updateLocation));

module.exports = router;
