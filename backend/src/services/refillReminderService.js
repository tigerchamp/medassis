/**
 * 开药倒计时提醒：首页「开药倒计时」里的药品，在剩余用量 <= 5 天时每天提醒一次。
 *
 * 与首页 js/pages.js 的口径保持一致：
 *   剩余天数 = 当前剩余库存（盒）× 每盒可用天数；
 *   每盒可用天数 = unitCapacity / (每日次数 × 每次剂量)，无容量时默认 30 天。
 *
 * 时间按北京时间（UTC+8），与 reminderService / reminderScheduleService 一致。
 */
'use strict';

const REFILL_REMIND_DAYS = 5;
const REFILL_REMIND_TIME = '09:00';
const DEFAULT_PER_DAY_PILLS = 3;
const DEFAULT_PACK_DAYS = 30;

function pad2(n) { return String(n).padStart(2, '0'); }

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

function parseDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const t = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(t) ? null : t;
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

/** 与前端 calcRefillDays(qty, packDays) 一致：qty 可为小数盒，向下取整并消除浮点误差 */
function calcRefillDays(qty, packDays) {
  const q = Number(qty) || 0;
  const p = Number(packDays) || 0;
  if (q <= 0 || p <= 0) return 0;
  return Math.max(0, Math.floor(q * p + 1e-6));
}

function perDayPillsOf(med) {
  const timesLen = Array.isArray(med.times) && med.times.length > 0
    ? med.times.length
    : (Number(med.frequency) || 2);
  const doseEach = med.doseAmount != null ? Number(med.doseAmount) : 1;
  return timesLen * (Number.isFinite(doseEach) && doseEach > 0 ? doseEach : 1);
}

/** 与首页 calcPackDays 一致：单位不一致时不做跨单位换算（如 500mg ÷ 20片），退回每盒约 30 天 */
function calcPackDays(unitCapacity, perDayPills, unitCapUnit, doseUnit) {
  if (unitCapUnit && doseUnit && unitCapUnit !== doseUnit) return DEFAULT_PACK_DAYS;
  const pillsPerDay = Math.max(1, perDayPills || DEFAULT_PER_DAY_PILLS);
  const cap = Number(unitCapacity);
  if (cap > 0) return Math.max(1, Math.floor(cap / pillsPerDay));
  return DEFAULT_PACK_DAYS;
}

/**
 * 把「长期用药 + 药箱库存 + 用药计划」翻译成首页开药倒计时同口径的药品列表。
 *
 * chronicRows: chronic_medications JOIN drug_inventory / drugs 的原始行（已按 family 过滤）
 * meds: formatMedication 格式化后的用药计划（用于借用每日次数/每次剂量、以及无长期用药时的回退）
 * allDrugs: formatDrug 格式化后的药箱聚合库存（用于回退分支和按人拆分余量）
 * elderFilter: 只统计该服药人的长期用药（首页按当前成员展示）
 *
 * @returns {Array<{name, daysLeft, drugCode, specification, manufacturer, elderId}>}
 */
function buildRefillStats(chronicRows = [], meds = [], allDrugs = [], elderFilter = null, now = new Date()) {
  const DAY_MS = 86400000;
  const todayUtc = parseDateOnly(dateStamp(beijingParts(now)));
  const activeMeds = (Array.isArray(meds) ? meds : []).filter(m => m && m.status === 'active');
  // 提醒按当前登录用户推送，与首页「选中成员」口径不同：不用 elderFilter 过滤用药计划，
  // 只借用同药名/编码的每日次数与每次剂量来估算每盒可用天数（优先按 drugCode 匹配）。
  const medsByName = new Map();
  const medsByCode = new Map();
  activeMeds.forEach(m => {
    if (!medsByName.has(m.name)) medsByName.set(m.name, m);
    if (m.drugCode && !medsByCode.has(m.drugCode)) medsByCode.set(m.drugCode, m);
  });
  const invByName = new Map();
  (Array.isArray(allDrugs) ? allDrugs : []).forEach(d => {
    if (!d) return;
    if (d.drugCode && !invByName.has(d.drugCode)) invByName.set(d.drugCode, d);
    if (d.name && !invByName.has(d.name)) invByName.set(d.name, d);
  });

  const chronicList = [];
  const seen = new Set();
  (Array.isArray(chronicRows) ? chronicRows : []).forEach(r => {
    const elderId = r.cm_elder_id || r.di_elder_id || null;
    if (elderFilter && elderId !== elderFilter) return;
    const drugCode = r.drug_code || r.cm_drug_code || '';
    const name = r.name || r.cm_drug_name || r.drug_name || '未命名药品';
    const key = `${drugCode ? 'CODE__' + drugCode : 'NAME__' + name}||${elderId || '__none__'}`;
    if (seen.has(key)) return;
    seen.add(key);
    chronicList.push({ r, elderId, drugCode, name });
  });

  if (chronicList.length > 0) {
    return chronicList.map(({ r, elderId, drugCode, name }) => {
      const mm = medsByCode.get(drugCode) || medsByName.get(name);
      const unitCapacity = Number(r.unit_capacity) || 0;
      const perDayPills = perDayPillsOf(mm || {}, unitCapacity);
      const doseUnit = (mm && mm.doseUnit) || '';
      const capUnit = r.unit_capacity_unit || '';
      const packDays = calcPackDays(unitCapacity, perDayPills, capUnit, doseUnit);
      const qty = r.remaining_quantity != null ? Number(r.remaining_quantity) : Number(r.quantity || 0);
      return {
        name,
        daysLeft: calcRefillDays(qty, packDays),
        drugCode,
        specification: r.specification || (mm && mm.specification) || '',
        manufacturer: r.manufacturer || (mm && mm.manufacturer) || '',
        elderId,
      };
    });
  }

  // 无长期用药设置时，与首页一样回退到当前服药人的用药计划
  return activeMeds
    .map(m => {
      const inv = invByName.get(m.drugCode) || invByName.get(m.name);
      const unitCapacity = inv ? Number(inv.unitCapacity) || 0 : 0;
      const perDayPills = perDayPillsOf(m, unitCapacity);
      const packDays = calcPackDays(unitCapacity, perDayPills, inv && inv.unitCapacityUnit, m.doseUnit);
      let daysLeft;
      if (m.endDate) {
        const endUtc = parseDateOnly(m.endDate);
        daysLeft = endUtc != null ? Math.max(0, Math.ceil((endUtc - todayUtc) / DAY_MS)) : 0;
      } else {
        const initialQty = m.quantity != null ? Number(m.quantity) : (inv ? Number(inv.quantity) : 1);
        let qty = initialQty;
        if (m.elderId && inv && Array.isArray(inv.byElder)) {
          const hit = inv.byElder.find(b => b.elderId === m.elderId);
          if (hit) qty = Number(hit.quantity);
        }
        const startUtc = parseDateOnly(m.startDate || (m.createdAt || '').slice(0, 10)) || todayUtc;
        const daysUsed = Math.max(0, Math.floor((todayUtc - startUtc) / DAY_MS));
        const totalDays = Math.max(1, initialQty * packDays);
        daysLeft = qty > initialQty
          ? calcRefillDays(qty, packDays)
          : Math.min(calcRefillDays(qty, packDays), Math.max(0, totalDays - daysUsed));
      }
      return {
        name: m.name,
        daysLeft,
        drugCode: m.drugCode || '',
        specification: m.specification || (inv && inv.specification) || '',
        manufacturer: (inv && inv.manufacturer) || '',
        elderId: m.elderId || null,
      };
    });
}

/**
 * 生成「剩余 <= 5 天」的每日开药提醒。
 * 同一药品同一天只有一条，id 稳定，供 due 去重和原生闹钟 tag 复用。
 *
 * @param {Array} stats buildRefillStats 的结果
 * @param {Date} now
 * @param {object} options { deliveredIds, lookaheadMinutes, nowMs }
 */
function buildDueRefillReminders(stats, now = new Date(), options = {}) {
  const p = beijingParts(now);
  const stamp = dateStamp(p);
  const nowMinutes = p.hour * 60 + p.minute;
  const minuteOfDay = parseTime(REFILL_REMIND_TIME);
  const lookahead = Number.isFinite(Number(options.lookaheadMinutes)) ? Number(options.lookaheadMinutes) : 15;
  const delivered = options.deliveredIds instanceof Set
    ? options.deliveredIds
    : new Set(Array.isArray(options.deliveredIds) ? options.deliveredIds : []);
  // 当天 09:00 之前的任意时刻都算「今日待发」（由 deliveredIds 按天去重保证每天只推一次）；
  // 09:00 之后不补发历史，避免跨天攒一堆旧提醒。
  if (nowMinutes > minuteOfDay || (nowMinutes === minuteOfDay && p.second > 15)) return [];

  const out = [];
  for (const s of (Array.isArray(stats) ? stats : [])) {
    if (!s || !(Number(s.daysLeft) <= REFILL_REMIND_DAYS)) continue;
    const id = `refill-${String(s.drugCode || s.name || 'drug')}-${stamp}-${REFILL_REMIND_TIME.replace(':', '_')}`
      .replace(/[^A-Za-z0-9._-]/g, '_');
    if (delivered.has(id)) continue;
    const daysLeft = Math.max(0, Number(s.daysLeft) || 0);
    out.push({
      id,
      title: '开药提醒',
      body: daysLeft === 0
        ? `「${s.name || '药品'}」已用完，请及时开药`
        : `「${s.name || '药品'}」还剩余 ${daysLeft} 天用量，请及时开药`,
      // 点击通知打开首页用药计划（WebToApp smart notifications / 轮询服务读 url）
      url: '/#home',
      clickUrl: '/#home',
      openUrl: '/#home',
      time: REFILL_REMIND_TIME,
      date: stamp,
      daysLeft,
      drugCode: s.drugCode || '',
      elderId: s.elderId || '',
    });
  }
  return out;
}

/**
 * 生成未来 days 天内要排进 WebToApp 本地闹钟的每日开药提醒。
 * 只排「预计仍在 5 天内」的日期；库存会随时间递减，因此未来一段时间每天都需要提醒。
 * 同一药品每个日期一条，tag 与 due 的 id 一致，重排时覆盖旧闹钟而不是重复弹。
 */
function buildScheduleRefillReminders(stats, now = new Date(), options = {}) {
  const days = Math.min(Math.max(1, Math.floor(Number(options.days) || 7)), 30);
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : now.getTime();
  const start = beijingParts(now);
  const startStamp = dateStamp(start);
  const startDayUtc = parseDateOnly(startStamp);
  const startMinutes = start.hour * 60 + start.minute + 1;
  const minuteOfDay = parseTime(REFILL_REMIND_TIME);
  const out = [];

  for (const s of (Array.isArray(stats) ? stats : [])) {
    if (!s || !(Number(s.daysLeft) <= REFILL_REMIND_DAYS)) continue;
    const base = String(s.drugCode || s.name || 'drug');
    for (let offset = 0; offset < days; offset++) {
      // 今天剩 N 天，第 offset 天时理论上还剩 N - offset 天；超过 5 天就不再提醒
      const daysLeftOnDay = Number(s.daysLeft) - offset;
      if (daysLeftOnDay < 1 || daysLeftOnDay > REFILL_REMIND_DAYS) continue;
      const dayUtc = startDayUtc + offset * 86400000;
      const stamp = dateStamp(beijingParts(new Date(dayUtc)));
      const triggerAt = dayUtc + minuteOfDay * 60000 - 8 * 3600000;
      if (offset === 0 && minuteOfDay < startMinutes) {
        const inGrace = !Number.isFinite(options.nowMs)
          && minuteOfDay === start.hour * 60 + start.minute
          && start.second <= 15 && triggerAt > nowMs - 15000;
        if (!inGrace) continue;
      }
      if (triggerAt <= nowMs - 15000) continue;
      const effectiveTriggerAt = Math.max(triggerAt, nowMs + 1000);
      const id = `refill-${base}-${stamp}-${REFILL_REMIND_TIME.replace(':', '_')}`
        .replace(/[^A-Za-z0-9._-]/g, '_');
      const daysLeft = Math.max(0, daysLeftOnDay);
      out.push({
        tag: id,
        title: '开药提醒',
        body: daysLeft === 0
          ? `「${s.name || '药品'}」已用完，请及时开药`
          : `「${s.name || '药品'}」还剩余 ${daysLeft} 天用量，请及时开药`,
        // 点击本地开药闹钟应回到首页用药计划（WebToApp BridgeAlarmReceiver 读 deepLink）
        deepLink: '/#home',
        url: '/#home',
        clickUrl: '/#home',
        openUrl: '/#home',
        triggerAt: effectiveTriggerAt,
        time: REFILL_REMIND_TIME,
        date: stamp,
        daysLeft,
        drugCode: s.drugCode || '',
        elderId: s.elderId || '',
      });
    }
  }
  out.sort((a, b) => a.triggerAt - b.triggerAt);
  return out;
}

module.exports = {
  REFILL_REMIND_DAYS,
  REFILL_REMIND_TIME,
  calcRefillDays,
  calcPackDays,
  buildRefillStats,
  buildDueRefillReminders,
  buildScheduleRefillReminders,
  beijingParts,
  dateStamp,
};
