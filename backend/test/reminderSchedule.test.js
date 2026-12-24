// 本地闹钟排程计划：纯逻辑回归（不连数据库）
// 关键约束：北京时间、跨天窗口、起止日期、tag 稳定、已过去的分钟不排。
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildSchedulePlan,
  normalizeDays,
  parseTime,
  DEFAULT_SCHEDULE_DAYS,
  MAX_SCHEDULE_DAYS,
} = require('../src/services/reminderScheduleService');

// 2026-11-25 08:10 北京时间 = 00:10 UTC
const NOW = new Date('2026-11-25T00:10:00.000Z');
const baseMed = {
  id: 'med-1',
  elderId: 'elder-1',
  name: '维生素D',
  doseAmount: 400,
  doseUnit: 'IU',
  times: ['08:10', '08:15', '20:00'],
  startDate: '2026-01-01',
  endDate: null,
  status: 'active',
  reminder: true,
};

test('parseTime / normalizeDays 的边界处理', () => {
  assert.equal(parseTime('08:15'), 495);
  assert.equal(parseTime('8:15'), 495);
  assert.equal(parseTime('24:00'), null);
  assert.equal(parseTime('12:60'), null);
  assert.equal(parseTime(null), null);
  assert.equal(normalizeDays('abc'), DEFAULT_SCHEDULE_DAYS);
  assert.equal(normalizeDays(-1), DEFAULT_SCHEDULE_DAYS);
  assert.equal(normalizeDays(9999), MAX_SCHEDULE_DAYS);
});

test('已过去的整分钟不排，未来时刻按北京时间排', () => {
  const plan = buildSchedulePlan([baseMed], NOW, { days: 2, nowMs: NOW.getTime() });
  const today = plan.filter(n => n.date === '2026-11-25');
  assert.deepEqual(today.map(n => n.time), ['08:15', '20:00']);
  assert.equal(today[0].tag, 'med-med-1-2026-11-25-08_15');
  assert.equal(today[0].body, '维生素D 400IU 08:15，该吃药了');
  assert.equal(today[0].triggerAt, Date.parse('2026-11-25T00:15:00.000Z'));
  assert.equal(plan.filter(n => n.date === '2026-11-26').length, 3);
});

test('tag 稳定且与日期+时间绑定，跨天不重复', () => {
  const plan = buildSchedulePlan([baseMed], NOW, { days: 2 });
  const tags = plan.map(n => n.tag);
  assert.equal(new Set(tags).size, tags.length);
  assert.ok(tags.includes('med-med-1-2026-11-26-08_10'));
});

test('reminder=false / ended / 未开始 / 已结束的用药不排', () => {
  const cases = [
    { ...baseMed, reminder: false },
    { ...baseMed, status: 'ended' },
    { ...baseMed, startDate: '2026-11-26' },
    { ...baseMed, endDate: '2026-11-24' },
  ];
  cases.forEach(med => assert.deepEqual(buildSchedulePlan([med], NOW, { days: 2 }), []));
});

test('结束日期只排到当天，times 非法值跳过', () => {
  const med = { ...baseMed, endDate: '2026-11-25', times: ['bad', null, '08:15', '25:00'] };
  const plan = buildSchedulePlan([med], NOW, { days: 2 });
  assert.equal(plan.length, 1);
  assert.equal(plan[0].time, '08:15');
});

test('nowMs 回退：triggerAt 已过的点不排', () => {
  const plan = buildSchedulePlan([baseMed], NOW, { days: 2, nowMs: Date.parse('2026-11-25T00:20:00Z') });
  assert.ok(!plan.some(n => n.date === '2026-11-25' && n.time === '08:15'));
  assert.ok(!plan.some(n => n.date === '2026-11-25' && n.time === '08:10'));
});

test('输出按触发时间升序，id 含特殊字符时 tag 安全', () => {
  const plan = buildSchedulePlan([{ ...baseMed, id: 'weird id/中文' }], NOW, { days: 2 });
  assert.ok(plan.every((n, i) => i === 0 || n.triggerAt >= plan[i - 1].triggerAt));
  assert.ok(plan.every(n => /^med-[A-Za-z0-9._-]+$/.test(n.tag)));
});

test('刚跨过整点几秒内仍重排，更早的过去点不重排', () => {
  const now = new Date('2026-11-25T00:10:05.000Z'); // 北京 08:10:05
  const med = { ...baseMed, times: ['08:09', '08:10', '08:15'] };
  const plan = buildSchedulePlan([med], now, { days: 1 });
  assert.deepEqual(plan.map(n => n.time), ['08:10', '08:15']);
  assert.ok(plan[0].triggerAt > now.getTime(), '即将触发的闹钟 triggerAt 推到当前之后');
});
