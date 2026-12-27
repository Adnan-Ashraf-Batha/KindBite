'use strict';
const express = require('express');
const wrap = require('../utils/asyncHandler');
const { requireRole } = require('../middleware/auth');
const report = require('../controllers/report.controller');

const router = express.Router();
router.post('/', requireRole('donor', 'ngo', 'volunteer'), wrap(report.create));
router.get('/mine', requireRole('donor', 'ngo', 'volunteer'), wrap(report.mine));

module.exports = router;
