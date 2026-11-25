const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const { getDueReminders } = require('../controllers/reminderController');

router.use(authMiddleware);
router.get('/due', getDueReminders);

module.exports = router;
