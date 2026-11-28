const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const { getDueReminders } = require('../controllers/reminderController');
const { getSchedulePlan } = require('../controllers/reminderScheduleController');

router.use(authMiddleware);
router.get('/due', getDueReminders);
router.get('/schedule', getSchedulePlan);

module.exports = router;
