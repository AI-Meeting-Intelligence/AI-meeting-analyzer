const express = require('express');
const { verifyAuth } = require('../middleware/auth');
const { listTasks, createTask, updateTask, deleteTask, sendTaskReminder } = require('../controllers/taskController');

const router = express.Router();

router.use(verifyAuth);
router.get('/', listTasks);
router.post('/', createTask);
router.put('/:id', updateTask);
router.delete('/:id', deleteTask);
router.post('/:id/remind', sendTaskReminder);

module.exports = router;
