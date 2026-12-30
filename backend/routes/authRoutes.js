const express = require('express');
const { verifyAuth } = require('../middleware/auth');
const { syncUser, getMe, updateMe, listMembers } = require('../controllers/authController');

const router = express.Router();

router.use(verifyAuth);
router.post('/sync', syncUser);
router.get('/me', getMe);
router.put('/me', updateMe);
router.get('/members', listMembers);

module.exports = router;
