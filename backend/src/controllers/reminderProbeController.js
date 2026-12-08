/**
 * 客户端排程探测上报：把 WebView 里拿到的布尔/计数结果写进服务端日志。
 * 不接收 token、标题、正文等隐私数据；失败不影响客户端排程主流程。
 */
'use strict';

const logger = require('../utils/logger');

const BOOLEAN_FIELDS = ['nativeBridge', 'cancelAvailable'];
const COUNT_FIELDS = ['retry', 'status', 'total', 'future', 'past', 'requested', 'accepted', 'cancelled'];
const MAX_COUNT = 100000;

function normalize(body) {
  const meta = { event: '' };
  const source = body && typeof body === 'object' ? body : {};
  if (typeof source.event === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(source.event)) {
    meta.event = source.event;
  }
  BOOLEAN_FIELDS.forEach(key => {
    if (typeof source[key] === 'boolean') meta[key] = source[key];
  });
  COUNT_FIELDS.forEach(key => {
    if (Number.isInteger(source[key]) && source[key] >= 0 && source[key] <= MAX_COUNT) {
      meta[key] = source[key];
    }
  });
  if (typeof source.error === 'string') meta.error = source.error.slice(0, 120);
  return meta;
}

function reportProbe(req, res) {
  try {
    const meta = normalize(req.body);
    logger.info(`[FH-REMINDER-PROBE] ${meta.event}`, meta);
    res.json({ ok: true });
  } catch (err) {
    logger.error('客户端排程探测上报失败', { message: err && err.message });
    res.status(500).json({ error: '探测上报失败' });
  }
}

module.exports = { reportProbe };
