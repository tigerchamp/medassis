// js/reminders.js 的本地闹钟桥接：用最小 DOM/WebView 桩验证排程、覆盖与取消。
// 前端脚本没有模块系统，这里用 vm 在隔离上下文里加载，避免依赖浏览器环境。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadBridge({ scheduled = [], plan = [], withNative = true } = {}) {
  const store = new Map([['fh_token', 'test-token']]);
  const cancellations = [];
  const logs = [];
  const testConsole = Object.create(console);
  testConsole.log = (...args) => logs.push(args.map(String).join(' '));
  const native = withNative ? {
    scheduleNotification(payload) { scheduled.push(JSON.parse(payload)); return true; },
    cancelNotification(tag) { cancellations.push(tag); return true; },
  } : undefined;
  const sandbox = {
    window: { NativeBridge: native, API_BASE: '' },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
    },
    fetch: async () => ({ ok: true, json: async () => ({ notifications: plan }) }),
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
    console: testConsole,
  };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  const code = fs.readFileSync(path.resolve(__dirname, '../../js/reminders.js'), 'utf8');
  vm.runInContext(code, sandbox, { filename: 'reminders.js' });
  return { bridge: sandbox.window.ReminderBridge, scheduled, cancellations, store, logs };
}

const future = Date.now() + 3600 * 1000;

test('无原生桥时不排程，浏览器兜底照常启动', async () => {
  const { bridge, scheduled } = loadBridge({ withNative: false });
  await bridge.refreshSchedule();
  assert.equal(scheduled.length, 0);
});

test('登录时排未来闹钟，重复排程覆盖同一 tag 且不重复取消', async () => {
  const plan = [
    { tag: 'med-1-2026-11-25-08_15', title: '用药提醒', body: '维生素D', triggerAt: future },
  ];
  const first = loadBridge({ plan });
  await first.bridge.refreshSchedule();
  assert.equal(first.scheduled.length, 1);
  assert.equal(first.scheduled[0].triggerAt, future);

  const second = loadBridge({ plan, scheduled: first.scheduled });
  // 把缓存写成上次排程结果，模拟第二次打开 App
  second.store.set('fh_reminder_schedule', JSON.stringify(first.scheduled.map(n => ({ tag: n.tag, triggerAt: n.triggerAt }))));
  await second.bridge.refreshSchedule();
  assert.equal(second.cancellations.length, 0, '仍需要的闹钟不应被取消');
});

test('用药删除后取消旧闹钟；已触发的通知不被误关', async () => {
  const oldTag = 'med-9-2026-11-25-08_15';
  const { bridge, cancellations, store } = loadBridge({ plan: [] });
  store.set('fh_reminder_schedule', JSON.stringify([
    { tag: oldTag, triggerAt: future },                 // 仍排着但计划已无 → 取消
    { tag: 'med-8-2026-11-25-07_00', triggerAt: Date.now() - 1000 }, // 已触发 → 不动
  ]));
  await bridge.refreshSchedule();
  assert.deepEqual(cancellations, [oldTag]);
});

test('退出登录取消所有已排闹钟并清空缓存', () => {
  const { bridge, cancellations, store } = loadBridge({});
  store.set('fh_reminder_schedule', JSON.stringify([{ tag: 'med-1-x', triggerAt: future }]));
  bridge.clearSchedule();
  assert.deepEqual(cancellations, ['med-1-x']);
  assert.equal(store.get('fh_reminder_schedule'), '[]');
});


test('排程调试日志输出摘要，不打 token 或药品标题正文', async () => {
  const plan = [
    { tag: 'med-1-future', title: '用药提醒', body: '机密药品名 1片', triggerAt: future },
    { tag: 'med-2-past', title: '用药提醒', body: '过时药', triggerAt: Date.now() - 1000 },
  ];
  const { bridge, logs, store } = loadBridge({ plan });
  store.set('fh_token', 'super-secret-jwt-token');
  await bridge.refreshSchedule();

  const summary = logs.find(line => line.includes('[FH-REMINDER-DEBUG] 排程返回摘要'));
  assert.ok(summary, '应输出排程摘要日志');
  assert.match(summary, /"total":2/);
  assert.match(summary, /"future":1/);
  assert.match(summary, /"past":1/);
  assert.match(summary, /med-1-future/);
  assert.doesNotMatch(summary, /super-secret-jwt-token/);
  assert.doesNotMatch(summary, /机密药品名/);

  const result = logs.find(line => line.includes('[FH-REMINDER-DEBUG] 本地闹钟提交结果'));
  assert.match(result, /"requested":1/);
  assert.match(result, /"accepted":1/);
});

test('fh_reminder_debug=off 时不输出调试日志', async () => {
  const { bridge, logs, store } = loadBridge({ plan: [] });
  store.set('fh_reminder_debug', 'off');
  await bridge.refreshSchedule();
  assert.equal(logs.some(line => line.includes('[FH-REMINDER-DEBUG]')), false);
});
