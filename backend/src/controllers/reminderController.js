/**
 * 用药提醒推送接口：供 WebToApp 的 WebSocket / 轮询通知服务拉取。
 */
'use strict';

const { getPool } = require('../config/database');
const { selfReminderFilter } = require('../utils/familyAccess');
const { formatMedication } = require('./medicationController');
const { buildDueReminders, normalizeLookahead } = require('../services/reminderService');
const logger = require('../utils/logger');

// 服务重启会清空这份内存表；客户端按 id 去重，因此重复拉取只会补偿漏发，不会重复弹通知。
// key = userId，value = { ids, at }，合并已发 id 避免多通道互相覆盖，超过 TTL 清理。
const deliveredByUser = new Map();
const DELIVERED_TTL_MS = 24 * 60 * 60 * 1000;

function takeDelivered(userId, validIds, nowMs = Date.now()) {
  for (const [id, entry] of deliveredByUser) {
    if (nowMs - entry.at > DELIVERED_TTL_MS) deliveredByUser.delete(id);
  }
  const previous = deliveredByUser.get(userId)?.ids || new Set();
  // 合并而非替换：原生轮询服务与页面轮询可能命中不同窗口，替换会把已发过的
  // 提醒重新算作未发，造成「出来一大堆」；TTL 定期清理避免内存增长。
  const next = new Set([...previous, ...validIds]);
  deliveredByUser.set(userId, { ids: next, at: nowMs });
  return previous;
}

async function getDueReminders(req, res) {
  try {
    const familyId = req.familyId;
    const access = selfReminderFilter(req.user.id, familyId, 'm.');
    const [rows] = await getPool().query(
      `SELECT m.* FROM medications m
       WHERE (${access.sql}) AND m.status = 'active' AND m.reminder = 1`,
      access.params
    );
    const meds = rows.map(formatMedication);
    const now = new Date();
    const lookaheadMinutes = normalizeLookahead(req.query.lookaheadMinutes);
    const upcoming = buildDueReminders(meds, now, { lookaheadMinutes });
    const due = buildDueReminders(meds, now, {
      lookaheadMinutes,
      deliveredIds: takeDelivered(req.user.id, upcoming.map((r) => r.id)),
    });
    res.json({ notifications: due, serverTime: now.toISOString() });
  } catch (err) {
    logger.error('获取用药提醒失败', { message: err && err.message, stack: err && err.stack });
    res.status(500).json({ error: '获取用药提醒失败' });
  }
}

module.exports = { getDueReminders, takeDelivered };
