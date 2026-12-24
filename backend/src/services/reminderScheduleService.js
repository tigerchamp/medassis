/**
 * 本地闹钟排程：把用药计划翻译成 WebToApp NativeBridge.scheduleNotification 的入参。
 *
 * 页面在登录后拉取本人家庭的全部 active 用药，按服药时间排成本地系统通知。
 * 闹钟由 Android AlarmManager 持有，App 退到后台或进程被回收后仍可触发；
 * 只排未来窗口内的服药点，页面再次打开时用同一个 tag 重排（FLAG_UPDATE_CURRENT 覆盖旧闹钟）。
 *
 * 时间按北京时间（UTC+8）算，与 reminderService 保持一致，不依赖运行机器时区。
 */
'use strict';

const DEFAULT_SCHEDULE_DAYS = 7;
const MAX_SCHEDULE_DAYS = 30;

function pad2(n) { return String(n).padStart(2, '0'); }

/** 北京时间（UTC+8）下的年月日，不依赖进程时区 */
function beijingParts(now) {
  const d = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
  };
}

function dateStamp(p) {
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

function parseTime(value) {
  if (typeof value !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

function parseDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const t = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(t) ? null : t;
}

function normalizeDays(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_SCHEDULE_DAYS;
  return Math.min(Math.floor(n), MAX_SCHEDULE_DAYS);
}

/**
 * 生成未来 days 天内要排的本地通知。
 *
 * @param {Array} medications 已按家庭权限过滤、formatMedication 格式化后的用药
 * @param {Date} now 当前时刻
 * @param {object} options { days, nowMs }
 * @returns {Array<{tag,title,body,triggerAt,time,date,medicationId}>}
 */
function buildSchedulePlan(medications, now = new Date(), options = {}) {
  const days = normalizeDays(options.days);
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : now.getTime();
  const start = beijingParts(now);
  const startStamp = dateStamp(start);
  const startMinutes = start.hour * 60 + start.minute + 1; // 已过去的整分钟不排
  const startDayUtc = parseDateOnly(startStamp);
  const out = [];

  for (const med of (Array.isArray(medications) ? medications : [])) {
    if (!med || med.reminder === false || med.status === 'ended') continue;
    if (med.startDate && med.startDate > startStamp) continue;

    for (let offset = 0; offset < days; offset++) {
      const dayUtc = startDayUtc + offset * 86400000;
      const d = beijingParts(new Date(dayUtc));
      const stamp = dateStamp(d);
      if (med.endDate && med.endDate < stamp) continue;

      for (const raw of (Array.isArray(med.times) ? med.times : [])) {
        const minuteOfDay = parseTime(raw);
        if (minuteOfDay === null) continue;
        const time = `${pad2(Math.floor(minuteOfDay / 60))}:${pad2(minuteOfDay % 60)}`;
        const triggerAt = dayUtc + minuteOfDay * 60000 - 8 * 3600000;
        if (offset === 0 && minuteOfDay < startMinutes) {
          // 只在当前分钟刚过 15 秒内、未显式回退 nowMs 时重排一次，覆盖边界漏发
          const inGrace = !Number.isFinite(options.nowMs)
            && minuteOfDay === start.hour * 60 + start.minute
            && start.second <= 15 && triggerAt > nowMs - 15000;
          if (!inGrace) continue;
        }
        if (triggerAt <= nowMs - 15000) continue;
        const effectiveTriggerAt = Math.max(triggerAt, nowMs + 1000);

        const id = `med-${med.id}-${stamp}-${time}`.replace(/[^A-Za-z0-9._-]/g, '_');
        const parts = [med.name || '药品'];
        if (med.doseAmount != null && med.doseUnit) parts.push(`${med.doseAmount}${med.doseUnit}`);
        else if (med.dose) parts.push(med.dose);

        out.push({
          tag: id,
          title: '用药提醒',
          body: `${parts.join(' ')} ${time}，该吃药了`,
          triggerAt: effectiveTriggerAt,
          time,
          date: stamp,
          medicationId: med.id,
        });
      }
    }
  }

  out.sort((a, b) => a.triggerAt - b.triggerAt);
  return out;
}

module.exports = {
  buildSchedulePlan,
  normalizeDays,
  parseTime,
  DEFAULT_SCHEDULE_DAYS,
  MAX_SCHEDULE_DAYS,
};
