'use strict';
const express = require('express');
const wrap = require('../utils/asyncHandler');
const { requireRole } = require('../middleware/auth');
const admin = require('../controllers/admin.controller');
const actions = require('../controllers/adminActions.controller');

const router = express.Router();
router.use(requireRole('admin')); // EVERY address under /api/admin needs a logged-in admin

// reading
router.get('/overview', wrap(admin.overview));
router.get('/ngos', wrap(admin.listNgos));
router.get('/ngos/pending', wrap(admin.pendingNgos));
router.get('/users', wrap(admin.listUsers));
router.get('/donations', wrap(admin.listDonations));
router.get('/donations/:id', wrap(admin.getDonation));
router.get('/deliveries', wrap(admin.listDeliveries));
router.get('/reports', wrap(admin.listReports));
router.get('/audit', wrap(admin.listAudit));
router.get('/audit-log', wrap(admin.auditLog));

// NGO applications
router.post('/ngos/:id/verify', wrap(actions.verifyNgo));
router.post('/ngos/:id/reject', wrap(actions.rejectNgo));
router.post('/ngos/:id/suspend', wrap(actions.suspendNgo));
router.post('/ngos/:id/reactivate', wrap(actions.reactivateNgo));

// accounts
router.post('/users/:id/deactivate', wrap(actions.deactivateUser));
router.post('/users/:id/reactivate', wrap(actions.reactivateUser));

// donations and deliveries
router.post('/donations/:id/remove', wrap(actions.removeDonation));
router.post('/donations/:id/restore', wrap(actions.restoreDonation));
router.post('/donations/:id/note', wrap(actions.noteDonation));
router.post('/deliveries/:id/reassign', wrap(actions.reassignDelivery));
router.post('/deliveries/:id/cancel', wrap(actions.cancelDelivery));

// reports
router.post('/reports/:id/start', wrap(actions.startReport));
router.post('/reports/:id/note', wrap(actions.noteReport));
router.post('/reports/:id/resolve', wrap(actions.resolveReport));

// demo data (switched off unless DEMO_RESET=true on a development server)
router.post('/system/reset-demo', wrap(actions.resetDemo));

module.exports = router;
