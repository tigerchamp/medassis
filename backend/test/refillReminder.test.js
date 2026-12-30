// 开药倒计时每日提醒回归（ISSUE #57）：
// 首页开药倒计时里的药品，在剩余用量 <= 5 天时每天 09:00（北京时间）提醒一次。
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  REFILL_REMIND_DAYS,
  calcRefillDays,
  calcPackDays,
  buildRefillStats,
  buildDueRefillReminders,
  buildScheduleRefillReminders,
} = require('../src/services/refillReminderService');

// 2026-11-25 00:05 UTC = 北京时间 08:05
const NOW = new Date('2026-11-25T00:05:00.000Z');
const DAY_MS = 86400000;
const stamp = (offset) => new Date(Date.parse('2026-11-25T00:00:00Z') + offset * DAY_MS)
  .toISOString().slice(0, 10);

function chronicRow(extra = {}) {
  return {
    cm_id: 'cm1', cm_drug_code: 'D001', cm_drug_name: '阿托伐他汀',
    cm_elder_id: 'e1', di_elder_id: 'e1',
    drug_code: 'D001', name: '阿托伐他汀', quantity: 1, remaining_quantity: 1,
    unit_capacity: 20, unit_capacity_unit: '片',
    specification: '20片/盒', manufacturer: '某药厂',
    ...extra,
  };
}

function med(extra = {}) {
  return {
    id: 'm1', elderId: 'e1', drugCode: 'D001', name: '阿托伐他汀',
    times: ['08:00'], doseAmount: 1, doseUnit: '片',
    quantity: 1, startDate: '2026-11-01', status: 'active', reminder: true,
    ...extra,
  };
}

test('剩余天数与前端 calcRefillDays 同口径：小数盒 + 浮点误差容差', () => {
  assert.equal(calcRefillDays(1, 20), 20);
  assert.equal(calcRefillDays(0.25, 20), 5);
  assert.equal(calcRefillDays(0.95, 20), 19);
  assert.equal(calcRefillDays(0, 20), 0);
  assert.equal(calcPackDays(20, 2, '片', '片'), 10);
  assert.equal(calcPackDays(20, 2, '片', 'mg'), 30, '剂量单位与包装单位不一致时不做跨单位换算');
  assert.equal(calcPackDays(null, 2), 30);
  assert.equal(REFILL_REMIND_DAYS, 5);
});

test('长期用药：5 天用量触发提醒，6 天不触发，0 天也触发', () => {
  const m = [med()];
  const stats = [
    buildRefillStats([chronicRow({ remaining_quantity: 0.25 })], m), // 0.25*20 = 5 天
    buildRefillStats([chronicRow({ remaining_quantity: 0.30 })], m), // 6 天
    buildRefillStats([chronicRow({ remaining_quantity: 0 })], m),    // 0 天
  ];
  assert.equal(stats[0][0].daysLeft, 5);
  assert.equal(stats[1][0].daysLeft, 6);
  assert.equal(stats[2][0].daysLeft, 0);
  const due = buildDueRefillReminders([...stats[0], ...stats[1], ...stats[2]], NOW, { lookaheadMinutes: 15 });
  assert.equal(due.length, 2);
  assert.match(due[0].body, /阿托伐他汀/);
  assert.match(due[0].body, /剩余 5 天/);
  assert.match(due[1].body, /已用完/);
  assert.equal(due[0].title, '开药提醒');
  assert.equal(due[0].url, '/#home');
  assert.equal(due[0].date, '2026-11-25');
});

test('同一药品同一天只有一条提醒，id 稳定且被去重后不重复发', () => {
  const stats = buildRefillStats([chronicRow({ remaining_quantity: 0.25 })], [med()]);
  const first = buildDueRefillReminders(stats, NOW, { lookaheadMinutes: 15 });
  assert.equal(first.length, 1);
  assert.match(first[0].id, /^refill-D001-2026-11-25-09_00$/);
  const second = buildDueRefillReminders(stats, NOW, { lookaheadMinutes: 15, deliveredIds: [first[0].id] });
  assert.deepEqual(second, []);
});

test('当天 09:00 前可补发一次，过点后不攒历史补发', () => {
  const stats = buildRefillStats([chronicRow({ remaining_quantity: 0.25 })], [med()]);
  // 北京 00:05（轮询服务早期启动即可补发当天提醒，按天 id 去重）
  assert.equal(buildDueRefillReminders(stats, new Date('2026-11-25T00:05:00Z'), { lookaheadMinutes: 15 }).length, 1);
  // 北京 08:45（09:00 前 15 分钟窗口内）
  assert.equal(buildDueRefillReminders(stats, new Date('2026-11-25T00:45:00Z'), { lookaheadMinutes: 15 }).length, 1);
  // 北京 09:00:05（刚过整点 5 秒，补发一次）
  assert.equal(buildDueRefillReminders(stats, new Date('2026-11-25T01:00:05Z'), { lookaheadMinutes: 15 }).length, 1);
  // 北京 10:00（早已过点，不攒历史补发）
  assert.deepEqual(buildDueRefillReminders(stats, new Date('2026-11-25T02:00:00Z'), { lookaheadMinutes: 15 }), []);
});

test('本地闹钟排程：每天一条，剩余天数随日期递减，超过 5 天后停止', () => {
  const stats = buildRefillStats([chronicRow({ remaining_quantity: 0.25 })], [med()]); // 5 天
  const plan = buildScheduleRefillReminders(stats, NOW, { days: 7, nowMs: NOW.getTime() });
  assert.equal(plan.length, 5, '今天(5天)到 4 天后(1天)共 5 天');
  assert.deepEqual(plan.map(n => n.date), [0, 1, 2, 3, 4].map(stamp));
  assert.deepEqual(plan.map(n => n.daysLeft), [5, 4, 3, 2, 1]);
  assert.equal(new Set(plan.map(n => n.tag)).size, plan.length);
  assert.equal(plan[0].triggerAt, Date.parse('2026-11-25T01:00:00.000Z'));
  assert.equal(plan[0].title, '开药提醒');
  assert.ok(plan.every((n, i) => i === 0 || n.triggerAt >= plan[i - 1].triggerAt));
});

test('6 天用量的药不排开药提醒', () => {
  const stats = buildRefillStats([chronicRow({ remaining_quantity: 0.30 })], [med()]);
  assert.deepEqual(buildScheduleRefillReminders(stats, NOW, { days: 7 }), []);
});

test('回退分支（无长期用药）：按用药计划 + 药箱余量计算，5 天时触发', () => {
  // 1 盒 20 片、每天 2 次×1 片 = 10 天/盒；起始日 5 天前、余量 1 盒 → 剩余 5 天
  const m = [med({ drugCode: '', startDate: stamp(-5), times: ['08:00', '20:00'] })];
  const allDrugs = [{
    name: '阿托伐他汀', unitCapacity: 20, unitCapacityUnit: '片',
    quantity: 1, byElder: [{ elderId: 'e1', quantity: 1 }],
  }];
  const stats = buildRefillStats([], m, allDrugs, 'e1', NOW);
  assert.equal(stats[0].daysLeft, 5);
  assert.equal(buildDueRefillReminders(stats, NOW, { lookaheadMinutes: 15 }).length, 1);
});

test('只统计指定服药人的药品，避免跨成员误提醒', () => {
  const chronic = [
    chronicRow({ cm_elder_id: 'e1', di_elder_id: 'e1', remaining_quantity: 0.25 }),
    chronicRow({ cm_id: 'cm2', cm_drug_code: 'D002', cm_drug_name: '维生素D',
      cm_elder_id: 'e2', di_elder_id: 'e2', drug_code: 'D002', name: '维生素D',
      remaining_quantity: 0.25 }),
  ];
  const m = [med(), med({ id: 'm2', elderId: 'e2', drugCode: 'D002', name: '维生素D' })];
  const stats = buildRefillStats(chronic, m, [], 'e1');
  assert.equal(stats.length, 1);
  assert.equal(stats[0].name, '阿托伐他汀');
});

test('多服药人：回退分支按各自用药计划估算，不串药', () => {
  const m = [
    med({ id: 'm1', elderId: 'e1', drugCode: 'D001', name: '药A', startDate: stamp(-5), times: ['08:00', '20:00'] }),
    med({ id: 'm2', elderId: 'e2', drugCode: 'D002', name: '药B', startDate: stamp(-1), times: ['08:00', '20:00'] }),
  ];
  const allDrugs = [
    { name: '药A', unitCapacity: 20, unitCapacityUnit: '片', quantity: 1, byElder: [{ elderId: 'e1', quantity: 1 }] },
    { name: '药B', unitCapacity: 20, unitCapacityUnit: '片', quantity: 1, byElder: [{ elderId: 'e2', quantity: 1 }] },
  ];
  const stats = buildRefillStats([], m, allDrugs, null, NOW);
  assert.equal(stats.length, 2);
  assert.equal(stats.find(s => s.name === '药A').daysLeft, 5);
  assert.equal(stats.find(s => s.name === '药B').daysLeft, 9);
});
