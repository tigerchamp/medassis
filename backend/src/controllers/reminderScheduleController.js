/**
 * 本地闹钟排程接口：供页面在登录后把当前用户的用药计划排进 WebToApp 原生闹钟。
 */
'use strict';

const { getPool } = require('../config/database');
const { selfReminderFilter } = require('../utils/familyAccess');
const { formatMedication } = require('./medicationController');
const { buildSchedulePlan, normalizeDays } = require('../services/reminderScheduleService');
const logger = require('../utils/logger');

async function getSchedulePlan(req, res) {
  try {
    const access = selfReminderFilter(req.user.id, req.familyId, 'm.');
    const [rows] = await getPool().query(
      `SELECT m.* FROM medications m
       WHERE (${access.sql}) AND m.status = 'active' AND m.reminder = 1`,
      access.params
    );
    const meds = rows.map(formatMedication);
    const now = new Date();
    const plan = buildSchedulePlan(meds, now, { days: normalizeDays(req.query.days) });
    res.json({ notifications: plan, serverTime: now.toISOString() });
  } catch (err) {
    logger.error('获取用药提醒排程失败', { message: err && err.message, stack: err && err.stack });
    res.status(500).json({ error: '获取用药提醒排程失败' });
  }
}

module.exports = { getSchedulePlan };
