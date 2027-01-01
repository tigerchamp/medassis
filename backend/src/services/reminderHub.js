/**
 * 用药提醒的 WebSocket 推送：复用 WebToApp 原生 WebSocket 通知服务的通道。
 * 连接建立时用 query token 鉴权；之后只下发 {id,title,body,url} JSON，
 * 与 WebToApp NotificationWebSocketService 的解析规则一致。
 */
'use strict';

const { WebSocketServer } = require('ws');
const jwt = require('jsonwebtoken');
const { getPool } = require('../config/database');
const { selfReminderFilter } = require('../utils/familyAccess');
const { formatMedication } = require('../controllers/medicationController');
const { buildDueReminders, normalizeLookahead } = require('./reminderService');
const { buildDueRefillReminders } = require('./refillReminderService');
const { loadRefillStats } = require('../controllers/refillData');
const logger = require('../utils/logger');

const CHECK_INTERVAL_MS = 60 * 1000;
const SENT_TTL_MS = 24 * 60 * 60 * 1000;

function authenticate(url, requestHeaders = {}) {
  // WebToApp 的 ws_headers 是逐行的 `Key: Value`，鉴权头走 HTTP Header，
  // 同时兼容 query token（浏览器原生 WebSocket 无法自定义 Header）
  let token = url.searchParams.get('token');
  if (!token) {
    const auth = Object.entries(requestHeaders)
      .find(([k]) => String(k).toLowerCase() === 'authorization');
    if (auth && /^Bearer\s+/i.test(String(auth[1]))) token = String(auth[1]).replace(/^Bearer\s+/i, '');
  }
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your_jwt_secret');
    return { userId: decoded.userId, familyId: decoded.familyId };
  } catch (e) {
    return null;
  }
}

function attachReminderWebSocket(server) {
  const wss = new WebSocketServer({ server, path: '/api/reminders/ws' });
  const sentBySocket = new WeakMap();

  wss.on('connection', async (ws, req) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const auth = authenticate(url, req.headers);
    if (!auth) {
      ws.close(4401, 'unauthorized');
      return;
    }
    let familyId = auth.familyId;
    // 支持查询参数覆盖家庭组（与 HTTP 的 family-id 头对齐）
    const requestedFamily = url.searchParams.get('familyId');
    if (requestedFamily) {
      try {
        const [rows] = await getPool().query(
          'SELECT id FROM user_families WHERE user_id = ? AND family_id = ? LIMIT 1',
          [auth.userId, requestedFamily]
        );
        if (rows.length > 0) familyId = requestedFamily;
      } catch (e) { /* 旧模型无 user_families，沿用 token 里的家庭 */ }
    }
    const sent = new Set();
    sentBySocket.set(ws, sent);
    const keepAlive = setInterval(() => {
      if (ws.readyState === ws.OPEN) ws.ping();
    }, 30 * 1000);
    const lookahead = normalizeLookahead(url.searchParams.get('lookaheadMinutes'));

    const push = async () => {
      if (ws.readyState !== ws.OPEN) return;
      const access = selfReminderFilter(auth.userId, familyId, 'm.');
      const [rows] = await getPool().query(
        `SELECT m.* FROM medications m WHERE (${access.sql}) AND m.status = 'active' AND m.reminder = 1`,
        access.params
      );
      const now = new Date();
      if (sent.size > 500) {
        const cutoff = Date.now() - SENT_TTL_MS;
        for (const id of [...sent]) {
          const m = /^med-\d+-(\d{4}-\d{2}-\d{2})-(\d{2})_(\d{2})$/.exec(id);
          if (m && Date.parse(`${m[1]}T${m[2]}:${m[3]}:00+08:00`) < cutoff) sent.delete(id);
        }
      }
      const meds = rows.map(formatMedication);
      let refillStats = [];
      try {
        refillStats = await loadRefillStats(auth.userId, familyId, meds);
      } catch (e) {
        logger.warn('WebSocket 计算开药提醒失败', { message: e.message });
      }
      const due = [
        ...buildDueReminders(meds, now, { lookaheadMinutes: lookahead, deliveredIds: sent }),
        ...buildDueRefillReminders(refillStats, now, { lookaheadMinutes: lookahead, deliveredIds: sent }),
      ];
      due.forEach(r => {
        ws.send(JSON.stringify({ id: r.id, title: r.title, body: r.body, url: r.url }));
        sent.add(r.id);
      });
    };

    push().catch(err => logger.warn('WebSocket 首次推送用药提醒失败', { message: err.message }));
    const timer = setInterval(() => {
      push().catch(err => logger.warn('WebSocket 推送用药提醒失败', { message: err.message }));
    }, CHECK_INTERVAL_MS);
    const cleanup = () => { clearInterval(timer); clearInterval(keepAlive); };
    ws.on('close', cleanup);
    ws.on('error', cleanup);
  });
  return wss;
}

module.exports = { attachReminderWebSocket };
