/**
 * 用药提醒计划：把用药计划表翻译成 WebToApp 通知服务能直接消费的数据。
 *
 * 为什么由后端算「下一次提醒」：
 *   WebToApp 的 WebSocket / 轮询通知服务跑在独立的前台服务里，App 退到后台甚至
 *   进程被回收后仍可用；页面里的 setInterval / Notification 做不到这件事。
 *   服务只需定时拉 /api/reminders/due，拿到提醒就弹系统通知，不需要理解用药业务。
 *
 * 数据契约（与 WebToApp NotificationWebSocketService / PollingService 一致）：
 *   { id, title, body, url } —— 每次提醒的 id 必须稳定，供客户端去重。
 */
'use strict';

const DEFAULT_LOOKAHEAD_MINUTES = 15;
const MAX_LOOKAHEAD_MINUTES = 1440;

function pad2(n) { return String(n).padStart(2, '0'); }

/** 北京时间（UTC+8）下的日期与时间分量，不依赖运行机器的本地时区 */
function beijingParts(now) {
  const d = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

function beijingDateString(now) {
  const p = beijingParts(now);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** 'HH:mm' -> 当天 00:00 起的分钟数；格式非法返回 null */
function parseTime(value) {
  if (typeof value !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

function normalizeLookahead(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_LOOKAHEAD_MINUTES;
  return Math.min(Math.floor(n), MAX_LOOKAHEAD_MINUTES);
}

function parseDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const t = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(t) ? null : t;
}

/**
 * 生成未来 lookaheadMinutes 分钟内应推送的提醒。
 *
 * @param {Array} medications 已经按家庭权限过滤好的用药记录（格式化后的对象）
 * @param {Date} now 当前时刻
 * @param {object} options { lookaheadMinutes, deliveredIds }
 * @returns {Array<{id:string,title:string,body:string,url:string,time:string,medicationId:string,elderId:string}>}
 */
function buildDueReminders(medications, now = new Date(), options = {}) {
  const lookahead = normalizeLookahead(options.lookaheadMinutes);
  const delivered = options.deliveredIds instanceof Set
    ? options.deliveredIds
    : new Set(Array.isArray(options.deliveredIds) ? options.deliveredIds : []);
  const today = beijingDateString(now);
  const p = beijingParts(now);
  const nowMinutes = p.hour * 60 + p.minute;
  const todayStartUtc = parseDateOnly(today);
  const out = [];

  for (const med of Array.isArray(medications) ? medications : []) {
    if (!med || med.reminder === false || med.status === 'ended') continue;
    if (med.startDate && med.startDate > today) continue;
    if (med.endDate && med.endDate < today) continue;

    for (const raw of (Array.isArray(med.times) ? med.times : [])) {
      const minuteOfDay = parseTime(raw);
      if (minuteOfDay === null) continue;
      const delta = minuteOfDay - nowMinutes;
      // 正常只推未来窗口；仅同一分钟刚过整点时补推一次，避免跨分钟边界漏发，
      // 绝不把几小时前的旧时间点攒成一堆补发。
      const secondsPastMinute = now.getUTCSeconds();
      if (delta < (secondsPastMinute <= 15 ? -1 : 0) || delta > lookahead) continue;

      const time = `${pad2(Math.floor(minuteOfDay / 60))}:${pad2(minuteOfDay % 60)}`;
      const id = `med-${med.id}-${today}-${time}`.replace(/[^A-Za-z0-9._-]/g, '_');
      if (delivered.has(id)) continue;

      const title = '用药提醒';
      const parts = [med.name || '药品'];
      if (med.doseAmount != null && med.doseUnit) parts.push(`${med.doseAmount}${med.doseUnit}`);
      else if (med.dose) parts.push(med.dose);
      parts.push(time);
      const body = `${parts.join(' ')}，该吃药了`;

      out.push({
        id,
        title,
        body,
        // 点击通知回到用药计划页（WebToApp 配置为当前站点即可）
        url: '/#home',
        time,
        medicationId: med.id,
        elderId: med.elderId || '',
        dueAt: new Date(todayStartUtc + minuteOfDay * 60 * 1000 - 8 * 60 * 60 * 1000).toISOString(),
      });
    }
  }
  return out;
}

module.exports = {
  buildDueReminders,
  beijingDateString,
  parseTime,
  normalizeLookahead,
  DEFAULT_LOOKAHEAD_MINUTES,
};
