'use strict';
const express = require('express');
const wrap = require('../utils/asyncHandler');
const { requireRole } = require('../middleware/auth');
const donation = require('../controllers/donation.controller');

const router = express.Router();
router.post('/', requireRole('donor'), wrap(donation.create));
router.get('/available', requireRole('ngo'), wrap(donation.available));
router.get('/open-pickups', requireRole('volunteer'), wrap(donation.openPickups));
router.get('/mine', requireRole('donor', 'ngo', 'volunteer'), wrap(donation.mine));
router.post('/:id/request', requireRole('ngo'), wrap(donation.request));
router.post('/:id/accept', requireRole('volunteer'), wrap(donation.accept));
router.post('/:id/complete', requireRole('volunteer'), wrap(donation.complete));
router.post('/:id/withdraw', requireRole('donor'), wrap(donation.withdraw));

module.exports = router;
