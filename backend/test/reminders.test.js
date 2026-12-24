// 用药提醒计划：纯逻辑回归（不连数据库）
// 关键约束：北京时间、未来窗口、结束日期、已推送去重、非法时间不炸。
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildDueReminders,
  beijingDateString,
  parseTime,
  normalizeLookahead,
  DEFAULT_LOOKAHEAD_MINUTES,
} = require('../src/services/reminderService');
const { takeDelivered } = require('../src/controllers/reminderController');

// 2026-11-25 08:10 北京时间 = 00:10 UTC
const NOW = new Date('2026-11-25T00:10:00.000Z');
const baseMed = {
  id: 'med-1',
  elderId: 'elder-1',
  name: '维生素D',
  doseAmount: 400,
  doseUnit: 'IU',
  times: ['08:15', '20:00'],
  startDate: '2026-01-01',
  endDate: null,
  status: 'active',
  reminder: true,
};

test('北京时间日期字符串不受运行机器时区影响', () => {
  assert.equal(beijingDateString(new Date('2026-11-25T00:10:00Z')), '2026-11-25');
  assert.equal(beijingDateString(new Date('2026-11-24T16:10:00Z')), '2026-11-25');
});

test('parseTime 拒绝越界和非法格式', () => {
  assert.equal(parseTime('08:15'), 495);
  assert.equal(parseTime('8:15'), 495);
  assert.equal(parseTime('24:00'), null);
  assert.equal(parseTime('12:60'), null);
  assert.equal(parseTime(''), null);
  assert.equal(parseTime(null), null);
});

test('只推送窗口内的下一次服药时间', () => {
  const due = buildDueReminders([baseMed], NOW, { lookaheadMinutes: 15 });
  assert.equal(due.length, 1);
  assert.equal(due[0].time, '08:15');
  assert.equal(due[0].id, 'med-med-1-2026-11-25-08_15');
  assert.match(due[0].body, /维生素D 400IU 08:15/);
});

test('已推送过的提醒不会重复出现', () => {
  const due = buildDueReminders([baseMed], NOW, {
    lookaheadMinutes: 15,
    deliveredIds: ['med-med-1-2026-11-25-08_15'],
  });
  assert.deepEqual(due, []);
});

test('reminder=false / ended / 未开始 / 已结束的用药不推送', () => {
  const cases = [
    { ...baseMed, reminder: false },
    { ...baseMed, status: 'ended' },
    { ...baseMed, startDate: '2026-11-26' },
    { ...baseMed, endDate: '2026-11-24' },
  ];
  cases.forEach(med => {
    assert.deepEqual(buildDueReminders([med], NOW, { lookaheadMinutes: 15 }), []);
  });
});

test('times 含非法值、字符串或 null 时跳过非法项并保留有效项', () => {
  const med = { ...baseMed, times: ['bad', null, '08:15', '25:00'] };
  const due = buildDueReminders([med], NOW, { lookaheadMinutes: 15 });
  assert.equal(due.length, 1);
  assert.equal(due[0].time, '08:15');
});

test('同一时刻多条用药都推送，但 id 各不相同', () => {
  const meds = [baseMed, { ...baseMed, id: 'med-2', name: '钙片' }];
  const due = buildDueReminders(meds, NOW, { lookaheadMinutes: 15 });
  assert.equal(due.length, 2);
  assert.notEqual(due[0].id, due[1].id);
});

test('窗口非法时回落到默认值，并限制最大值', () => {
  assert.equal(normalizeLookahead('abc'), DEFAULT_LOOKAHEAD_MINUTES);
  assert.equal(normalizeLookahead(-10), DEFAULT_LOOKAHEAD_MINUTES);
  assert.equal(normalizeLookahead(99999), 1440);
});

test('客户端去重集合与后端 id 规则一致：id 只含安全字符', () => {
  const med = { ...baseMed, id: 'weird id/中文' };
  const [due] = buildDueReminders([med], NOW, { lookaheadMinutes: 15 });
  assert.match(due.id, /^med-[A-Za-z0-9._-]+$/);
});

test('仅同一分钟刚过时补推，历史服药点不会攒成一堆', () => {
  // 北京时间 08:10:30
  const now = new Date('2026-11-25T00:10:30.000Z');
  const med = { ...baseMed, times: ['08:09', '08:10', '08:15', '20:00'] };
  const due = buildDueReminders([med], now, { lookaheadMinutes: 15 });
  assert.deepEqual(due.map(n => n.time), ['08:10', '08:15']);
});

test('去重表合并而非替换，避免多通道互相覆盖导致重复弹', () => {
  const now = Date.now();
  const first = takeDelivered('u-1', ['med-1-2026-11-25-08_15'], now);
  assert.equal(first.size, 0);
  // 模拟另一通道只看到 08:20 的点，若替换会丢掉 08:15 导致重复
  takeDelivered('u-1', ['med-1-2026-11-25-08_20'], now);
  const third = takeDelivered('u-1', ['med-1-2026-11-25-08_20'], now);
  assert.ok(third.has('med-1-2026-11-25-08_15'));
  assert.ok(third.has('med-1-2026-11-25-08_20'));
});
