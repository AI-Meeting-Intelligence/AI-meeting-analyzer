const express = require('express');
const { verifyAuth } = require('../middleware/auth');
const { updateComment, deleteComment } = require('../controllers/commentController');

const router = express.Router();

router.use(verifyAuth);
router.put('/:commentId', updateComment);
router.delete('/:commentId', deleteComment);

module.exports = router;
