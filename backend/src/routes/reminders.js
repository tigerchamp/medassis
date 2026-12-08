const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const { getDueReminders } = require('../controllers/reminderController');
const { getSchedulePlan } = require('../controllers/reminderScheduleController');
const { reportProbe } = require('../controllers/reminderProbeController');

router.use(authMiddleware);
router.get('/due', getDueReminders);
router.get('/schedule', getSchedulePlan);
router.post('/probe', reportProbe);

module.exports = router;
