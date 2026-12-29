const express = require('express');
const { verifyAuth } = require('../middleware/auth');
const { getAnalyticsOverview } = require('../controllers/analyticsController');

const router = express.Router();

router.use(verifyAuth);
router.get('/overview', getAnalyticsOverview);

module.exports = router;
