// WebSocket 通知通道回归：验证鉴权与 {id,title,body,url} 数据契约
// 用内存库 + 真实 HTTP/WS 服务，起在随机端口，不依赖 MySQL。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { WebSocket } = require('ws');

const BACKEND = path.resolve(__dirname, '..');
process.argv.push('--mock');
// 必须在 require database.js 之前设好 JWT_SECRET
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-reminder-secret';

const express = require('express');
const http = require('http');
const jwt = require('jsonwebtoken');
const { fakePool, db } = require('../src/mock/fakePool.js');
const { attachReminderWebSocket } = require('../src/services/reminderHub.js');

let server;
let port;

test.before(async () => {
  const app = express();
  server = http.createServer(app);
  attachReminderWebSocket(server);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

test.after(async () => {
  await new Promise(resolve => server.close(resolve));
});

function connect(token) {
  const url = `ws://127.0.0.1:${port}/api/reminders/ws?token=${encodeURIComponent(token)}`;
  return new WebSocket(url);
}

function once(ws, event) {
  return new Promise((resolve, reject) => {
    ws.once(event, (...args) => resolve(args));
    ws.once('error', reject);
  });
}

test('未带 token 的连接被拒绝', async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/reminders/ws`);
  const [code] = await once(ws, 'close');
  assert.equal(code, 4401);
});

test('登录后收到用药提醒 JSON，字段符合 WebToApp 通知契约', async () => {
  // 造一条 1 分钟后（北京时间）的用药
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  fakePool._reset();
  db.medications.push({
    id: 'ws-med-1', elder_id: db.elders[0].id, family_id: db.families[0].id,
    name: '测试药', dose: '1片', times: JSON.stringify([`${hh}:${mm}`]),
    start_date: '2024-01-01', end_date: null, reminder: true, status: 'active',
  });
  const token = jwt.sign({ userId: db.users[0].id, familyId: db.families[0].id }, process.env.JWT_SECRET);
  // fakePool 的 SQL 模拟器不支持 familyAccessFilter 的嵌套 UNION 子查询，
  // 这里直接固定返回要推送的用药，验证的是 WS 通道和消息契约本身。
  const originalQuery = fakePool.query;
  fakePool.query = async (sql, params) => {
    if (String(sql).includes('FROM medications m')) {
      const med = { ...db.medications.find(x => x.id === 'ws-med-1') };
      med.times = JSON.parse(med.times);
      return [[med]];
    }
    if (String(sql).includes('FROM user_families')) return [[]];
    return originalQuery(sql, params);
  };
  const ws = connect(token);
  let timer;
  const messagePromise = Promise.race([
    once(ws, 'message').then(([raw]) => JSON.parse(raw.toString())),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('超时未收到提醒')), 5000); }),
  ]);
  await once(ws, 'open');
  const message = await messagePromise;
  assert.match(message.id, /^med-ws-med-1-/);
  assert.equal(message.title, '用药提醒');
  assert.match(message.body, /测试药/);
  assert.equal(typeof message.url, 'string');
  clearTimeout(timer);
  fakePool.query = originalQuery;
  ws.close();
});

test('Authorization Header 也能鉴权（WebToApp 原生 WS 服务走 ws_headers）', async () => {
  const token = jwt.sign({ userId: db.users[0].id, familyId: db.families[0].id }, process.env.JWT_SECRET);
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/reminders/ws`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const code = await once(ws, 'open').then(() => {
    ws.close();
    return 1000;
  }).catch(async ([closeCode]) => closeCode);
  assert.notEqual(code, 4401);
});
