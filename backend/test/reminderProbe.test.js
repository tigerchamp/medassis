// 客户端排程探测上报：鉴权、白名单字段、脱敏、非法输入。
process.argv.push('--mock');

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('http');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-probe-secret';
const { fakePool, db } = require('../src/mock/fakePool.js');
const reminderRoutes = require('../src/routes/reminders.js');
const logger = require('../src/utils/logger.js');

let server;
let base;
const logged = [];

const originalInfo = logger.info;
logger.info = (msg, meta) => logged.push({ msg, meta });
test.after(() => { logger.info = originalInfo; });

test.before(async () => {

  const app = express();
  app.use(express.json());
  app.use('/api/reminders', reminderRoutes);
  server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
});

function post(body, token) {
  return fetch(base + '/api/reminders/probe', {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: `Bearer ${token}` } : {}),
    body: JSON.stringify(body),
  });
}

function token() {
  return jwt.sign({ userId: db.users[0].id, familyId: db.families[0].id }, process.env.JWT_SECRET);
}

test('未登录上报探测返回 401', async () => {
  const res = await post({ event: 'native_schedule_result', requested: 1, accepted: 1 });
  assert.equal(res.status, 401);
});

test('登录后探测结果按白名单字段写入服务端日志', async () => {
  logged.length = 0;
  const res = await post({
    event: 'native_schedule_result',
    nativeBridge: true,
    cancelAvailable: true,
    requested: 3,
    accepted: 2,
    token: 'should-be-dropped',
    tags: ['secret-med-tag'],
    body: '机密药品名',
  }, token());
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(await res.json(), { ok: true });
  const line = logged.find(x => x.msg.includes('[FH-REMINDER-PROBE]'));
  assert.ok(line, '应写入探测日志');
  assert.match(line.msg, /native_schedule_result/);
  assert.equal(line.meta.requested, 3);
  assert.equal(line.meta.accepted, 2);
  assert.equal(line.meta.nativeBridge, true);
  assert.equal(line.meta.token, undefined);
  assert.equal(line.meta.tags, undefined);
  assert.equal(line.meta.body, undefined);
});

test('探测上报过滤非法字段和越界计数', async () => {
  logged.length = 0;
  const res = await post({
    event: '../bad event',
    total: -1,
    future: 1.5,
    accepted: 999999999,
    error: 'x'.repeat(500),
  }, token());
  assert.equal(res.status, 200);
  const line = logged.find(x => x.msg.includes('[FH-REMINDER-PROBE]'));
  assert.ok(line);
  assert.equal(line.meta.event, '');
  assert.equal(line.meta.total, undefined);
  assert.equal(line.meta.future, undefined);
  assert.equal(line.meta.accepted, undefined);
  assert.equal(line.meta.error.length, 120);
});
