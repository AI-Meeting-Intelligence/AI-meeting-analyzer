const express = require('express');
const { verifyAuth, requireRole } = require('../middleware/auth');
const { getAdminOverview, listUsers, updateUserRole, toggleUserStatus, listActivityLogs } = require('../controllers/adminController');

const router = express.Router();

router.use(verifyAuth, requireRole('admin'));
router.get('/overview', getAdminOverview);
router.get('/users', listUsers);
router.patch('/users/:id/role', updateUserRole);
router.patch('/users/:id/status', toggleUserStatus);
router.get('/activity', listActivityLogs);

module.exports = router;
