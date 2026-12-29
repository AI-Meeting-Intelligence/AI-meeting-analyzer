const express = require('express');
const { verifyAuth } = require('../middleware/auth');
const { exportPdf, exportDocx } = require('../controllers/reportController');

const router = express.Router();

router.use(verifyAuth);
router.get('/:meetingId/pdf', exportPdf);
router.get('/:meetingId/docx', exportDocx);

module.exports = router;
