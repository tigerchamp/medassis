// GET /api/reminders/due 回归：鉴权 + 去重 + 北京时间窗口
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

process.argv.push('--mock');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-reminder-secret';
const express = require('express');
const http = require('http');
const jwt = require('jsonwebtoken');
const { fakePool, db } = require('../src/mock/fakePool.js');
const reminderRoutes = require('../src/routes/reminders.js');

let server;
let base;

test.before(async () => {
  const app = express();
  app.use('/api/reminders', reminderRoutes);
  server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise(resolve => server.close(resolve));
});

function request(path, token) {
  return fetch(base + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
}

test('未登录访问提醒接口返回 401', async () => {
  const res = await request('/api/reminders/due');
  assert.equal(res.status, 401);
});

test('登录后只返回窗口内未推送过的提醒', async () => {
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  fakePool._reset();
  db.medications.push({
    id: 'due-med-1', elder_id: db.elders[0].id, family_id: db.families[0].id,
    name: '测试药', dose: '1片', times: JSON.stringify([`${hh}:${mm}`]),
    start_date: '2024-01-01', end_date: null, reminder: true, status: 'active',
  });
  const originalQuery = fakePool.query;
  fakePool.query = async (sql, params) => {
    if (String(sql).includes('FROM medications m')) {
      const med = { ...db.medications.find(x => x.id === 'due-med-1') };
      med.times = JSON.parse(med.times);
      return [[med]];
    }
    if (String(sql).includes('FROM users')) return [[db.users[0]]];
    return originalQuery(sql, params);
  };
  const token = jwt.sign({ userId: db.users[0].id, familyId: db.families[0].id }, process.env.JWT_SECRET);
  const res = await request('/api/reminders/due?lookaheadMinutes=15', token);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.notifications.length, 1);
  assert.equal(data.notifications[0].title, '用药提醒');
  const res2 = await request('/api/reminders/due?lookaheadMinutes=15', token);
  const data2 = await res2.json();
  assert.equal(data2.notifications.length, 0, '同一时刻的提醒只推一次');
  fakePool.query = originalQuery;
});

test('本地闹钟排程接口按当前家庭用药返回未来服药点', async () => {
  // 排 5 分钟后的服药点：本地闹钟不能排在已经过去的时刻
  const now = new Date(Date.now() + 5 * 60000 + 8 * 3600 * 1000);
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  fakePool._reset();
  db.medications.push({
    id: 'sched-med-1', elder_id: db.elders[0].id, family_id: db.families[0].id,
    name: '排程药', dose: '1片', times: JSON.stringify([`${hh}:${mm}`]),
    start_date: '2024-01-01', end_date: null, reminder: true, status: 'active',
  });
  const originalQuery = fakePool.query;
  fakePool.query = async (sql, params) => {
    if (String(sql).includes('FROM medications m')) {
      const med = { ...db.medications.find(x => x.id === 'sched-med-1') };
      med.times = JSON.parse(med.times);
      return [[med]];
    }
    if (String(sql).includes('FROM users')) return [[db.users[0]]];
    return originalQuery(sql, params);
  };
  const token = jwt.sign({ userId: db.users[0].id, familyId: db.families[0].id }, process.env.JWT_SECRET);
  const res = await request('/api/reminders/schedule?days=1', token);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.ok(Array.isArray(data.notifications));
  assert.ok(data.notifications.some(n => n.title === '用药提醒' && n.tag && n.triggerAt > Date.now()));
  fakePool.query = originalQuery;
});

test('Issue #20: 提醒只按登录用户本人取药，不再按家庭组共享范围', async () => {
  fakePool._reset();
  const token = jwt.sign({ userId: db.users[0].id, familyId: db.families[0].id }, process.env.JWT_SECRET);
  const captured = [];
  const originalQuery = fakePool.query;
  fakePool.query = async (sql, params) => {
    const text = String(sql);
    if (text.includes('FROM medications m') && text.includes("m.reminder = 1")) {
      captured.push({ sql: text, params });
      return [[]];
    }
    return originalQuery(sql, params);
  };
  try {
    for (const route of ['/api/reminders/due', '/api/reminders/schedule']) {
      const res = await request(route, token);
      assert.equal(res.status, 200);
      await res.json();
    }
  } finally {
    fakePool.query = originalQuery;
  }
  assert.equal(captured.length, 2, 'due / schedule 都应查用药');
  for (const q of captured) {
    assert.match(q.sql, /e\.user_id = \?/, '必须按登录用户筛选');
    assert.doesNotMatch(q.sql, /user_families/, '不能按家庭组共享范围筛选');
    assert.ok(q.params.includes(db.users[0].id), '参数里要带当前登录用户 ID');
  }
});

test('Issue #57: 剩余 <= 5 天用量的药品每日推送一次开药提醒（due + schedule + WS 契约）', async () => {
  fakePool._reset();
  const token = jwt.sign({ userId: db.users[0].id, familyId: db.families[0].id }, process.env.JWT_SECRET);
  const originalQuery = fakePool.query;
  // 1 盒 20 片、每天 2 次×1 片 = 10 天/盒；余量 0.5 盒 → 剩余 5 天
  const chronicRow = {
    cm_id: 'cm-refill', cm_drug_code: 'D057', cm_drug_name: '快用完的药',
    cm_elder_id: db.elders[0].id, di_elder_id: db.elders[0].id,
    drug_code: 'D057', name: '快用完的药', quantity: 1, remaining_quantity: 0.5,
    unit_capacity: 20, unit_capacity_unit: '片',
  };
  fakePool.query = async (sql, params) => {
    const text = String(sql);
    if (text.includes('FROM medications m')) return [[]];
    if (text.includes('FROM chronic_medications cm')) return [[chronicRow]];
    if (text.includes('FROM drug_inventory di')) return [[]];
    if (text.includes('FROM users')) return [[db.users[0]]];
    return originalQuery(sql, params);
  };
  try {
    const sched = await (await request('/api/reminders/schedule?days=3', token)).json();
    const refillPlan = sched.notifications.filter(n => n.title === '开药提醒');
    assert.equal(refillPlan.length, 2, '今天 09:00 已过、明天起每天排一条开药提醒');
    assert.ok(refillPlan.every(n => n.tag && n.triggerAt > Date.now()));
    assert.ok(refillPlan.every(n => n.url === '/#home' && n.clickUrl === '/#home' && n.openUrl === '/#home'),
      '点击本地开药闹钟应回到首页用药计划');
    assert.match(refillPlan[0].tag, /^refill-D057-/);
    assert.match(refillPlan[0].body, /快用完的药/);
    assert.match(refillPlan[0].body, /剩余 \d+ 天/);
    assert.deepEqual(refillPlan.map(n => n.daysLeft), [4, 3]);
    const dueRes = await request('/api/reminders/due?lookaheadMinutes=15', token);
    assert.equal(dueRes.status, 200);
    const due = await dueRes.json();
    for (const n of due.notifications.filter(x => x.title === '开药提醒')) {
      assert.equal(typeof n.id, 'string');
      assert.equal(typeof n.body, 'string');
      assert.equal(n.url, '/#home');
      assert.equal(n.clickUrl, '/#home');
      assert.equal(n.openUrl, '/#home');
      assert.ok(refillPlan.some(p => p.tag === n.id), 'due 的 id 与排程 tag 一致');
    }
  } finally {
    fakePool.query = originalQuery;
  }
});
