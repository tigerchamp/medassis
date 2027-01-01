// js/reminders.js 的本地闹钟桥接：用最小 DOM/WebView 桩验证排程、覆盖与取消。
// 前端脚本没有模块系统，这里用 vm 在隔离上下文里加载，避免依赖浏览器环境。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadBridge({ scheduled = [], plan = [], withNative = true, scheduleFetch, cancelFail = false, scheduleDelay = 0 } = {}) {
  const store = new Map([['fh_token', 'test-token']]);
  const cancellations = [];
  const logs = [];
  const probes = [];
  const intervals = [];
  const listeners = {};
  const notifications = [];
  const document = {
    visibilityState: 'hidden',
    addEventListener(name, fn) { (listeners[name] = listeners[name] || []).push(fn); },
  };
  const testConsole = Object.create(console);
  testConsole.log = (...args) => logs.push(args.map(String).join(' '));
  const native = withNative ? {
    scheduleNotification(payload) { scheduled.push(JSON.parse(payload)); return true; },
    cancelNotification(tag) {
      cancellations.push(tag);
      if (cancelFail) throw new Error('cancel failed');
      return true;
    },
  } : undefined;
  const sandbox = {
    window: { NativeBridge: native, API_BASE: '' },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
    },
    fetch: async (url, options) => {
      if (String(url).includes('/probe')) { probes.push({ url, options, body: JSON.parse(options.body) }); return { ok: true }; }
      if (scheduleFetch) return scheduleFetch(url, options);
      if (scheduleDelay) await new Promise(r => setTimeout(r, scheduleDelay));
      return { ok: true, json: async () => ({ notifications: plan }) };
    },
    document,
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
    console: testConsole,
    Notification: class MockNotification {
      constructor(title, options) { notifications.push({ title, options }); }
      static permission = 'granted';
    },
  };
  sandbox.window.Notification = sandbox.Notification;
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  const code = fs.readFileSync(path.resolve(__dirname, '../../js/reminders.js'), 'utf8');
  vm.runInContext(code, sandbox, { filename: 'reminders.js' });
  return {
    bridge: sandbox.window.ReminderBridge, scheduled, cancellations, store, logs, probes, intervals,
    document, listeners, notifications,
  };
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

test('用药删除/停用后取消旧闹钟，包括已过 triggerAt 但仍残留的', async () => {
  const futureTag = 'med-9-2026-11-25-08_15';
  const staleTag = 'med-10-2026-12-13-19_00'; // 停药前排的旧闹钟，triggerAt 已过但系统尚未触发
  const { bridge, cancellations, store } = loadBridge({ plan: [] });
  store.set('fh_reminder_schedule', JSON.stringify([
    { tag: futureTag, triggerAt: future },
    { tag: staleTag, triggerAt: Date.now() - 3600 * 1000 },
  ]));
  await bridge.refreshSchedule();
  assert.ok(cancellations.includes(futureTag), '未来的旧闹钟要取消');
  assert.ok(cancellations.includes(staleTag), '已过 triggerAt 的残留闹钟也要取消');
  assert.equal(store.get('fh_reminder_schedule'), '[]');
});

test('取消失败时保留缓存记录，下次刷新能重试取消', async () => {
  const staleTag = 'med-11-2026-12-13-19_00';
  const first = loadBridge({ plan: [], cancelFail: true });
  first.store.set('fh_reminder_schedule', JSON.stringify([{ tag: staleTag, triggerAt: Date.now() - 1000 }]));
  await first.bridge.refreshSchedule();
  assert.deepEqual(first.cancellations, [staleTag]);
  const keptAfterFail = JSON.parse(first.store.get('fh_reminder_schedule'));
  assert.equal(keptAfterFail.length, 1, '取消失败的记录仍在缓存里');
  assert.equal(keptAfterFail[0].tag, staleTag);

  // 取消能力恢复后，同一 tag 会被再次尝试取消
  const second = loadBridge({ plan: [] });
  second.store.set('fh_reminder_schedule', first.store.get('fh_reminder_schedule'));
  await second.bridge.refreshSchedule();
  assert.deepEqual(second.cancellations, [staleTag]);
  assert.equal(second.store.get('fh_reminder_schedule'), '[]');
});

test('退出登录取消失败时不清缓存，下次登录可重试', () => {
  const { bridge, cancellations, store } = loadBridge({ cancelFail: true });
  store.set('fh_reminder_schedule', JSON.stringify([{ tag: 'med-1-x', triggerAt: future }]));
  bridge.clearSchedule();
  assert.deepEqual(cancellations, ['med-1-x']);
  const left = JSON.parse(store.get('fh_reminder_schedule'));
  assert.equal(left.length, 1, '取消失败不能丢记录');
  assert.equal(left[0].tag, 'med-1-x');
});

test('登录后启动定期重排定时器（原生桥场景），退出登录停掉', () => {
  const { bridge, intervals } = loadBridge({});
  bridge.start();
  assert.equal(intervals.length, 2, '一个轮询 + 一个定期重排');
  assert.equal(intervals[1].ms, bridge.scheduleRefreshMs);
  bridge.stop();
  assert.equal(bridge._scheduleTimer, null);
});

test('回到前台立刻补一次 due 轮询并按最新计划对账', async () => {
  const staleTag = 'med-8-2026-11-25-07_00';
  const { bridge, cancellations, store, document, listeners } = loadBridge({ plan: [] });
  store.set('fh_reminder_schedule', JSON.stringify([{ tag: staleTag, triggerAt: Date.now() - 1000 }]));
  bridge.start();
  assert.equal((listeners.visibilitychange || []).length, 1, '应挂一次 visibilitychange 监听');
  bridge.stop();
  cancellations.length = 0;

  document.visibilityState = 'visible';
  (listeners.visibilitychange || []).forEach(fn => fn());
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));

  assert.ok(cancellations.includes(staleTag), '回到前台应把残留闹钟清掉');
});

test('切到后台的 visibilitychange 不做多余请求', () => {
  const { bridge, listeners, probes } = loadBridge({ plan: [] });
  bridge.start();
  probes.length = 0;
  bridge.check = () => { throw new Error('后台不应触发 check'); };
  bridge.refreshSchedule = () => { throw new Error('后台不应触发对账'); };
  Object.values(listeners).flat().forEach(fn => fn()); // visibilityState 仍为 hidden
  assert.equal(probes.length, 0);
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

  const summary = logs.find(line => line.includes('[FH-REMINDER-DEBUG] schedule_summary'));
  assert.ok(summary, '应输出排程摘要日志');
  assert.match(summary, /"total":2/);
  assert.match(summary, /"future":1/);
  assert.match(summary, /"past":1/);
  assert.match(summary, /med-1-future/);
  assert.doesNotMatch(summary, /super-secret-jwt-token/);
  assert.doesNotMatch(summary, /机密药品名/);

  const result = logs.find(line => line.includes('[FH-REMINDER-DEBUG] native_schedule_result'));
  assert.match(result, /"requested":1/);
  assert.match(result, /"accepted":1/);
});

test('fh_reminder_debug=off 时不输出调试日志', async () => {
  const { bridge, logs, store } = loadBridge({ plan: [] });
  store.set('fh_reminder_debug', 'off');
  await bridge.refreshSchedule();
  assert.equal(logs.some(line => line.includes('[FH-REMINDER-DEBUG]')), false);
});


test('探测结果上报服务端，只含白名单字段且不打 token / 药品正文', async () => {
  const plan = [
    { tag: 'med-1-future', title: '用药提醒', body: '机密药品名 1片', triggerAt: future },
  ];
  const { bridge, probes } = loadBridge({ plan });
  await bridge.refreshSchedule();

  const summary = probes.find(p => p.body.event === 'schedule_summary');
  assert.ok(summary, '应上报排程摘要');
  assert.match(summary.url, /\/api\/reminders\/probe$/);
  assert.equal(summary.options.method, 'POST');
  assert.equal(summary.body.total, 1);
  assert.equal(summary.body.future, 1);
  assert.equal(summary.body.nativeBridge, true);
  assert.equal(summary.body.tags, undefined, 'tag 只留在 console，不上报服务端');
  assert.equal(summary.body.firstTriggerAt, undefined);
  assert.equal(JSON.stringify(summary.body).includes('test-token'), false, 'token 不进 body');

  const result = probes.find(p => p.body.event === 'native_schedule_result');
  assert.ok(result);
  assert.equal(result.body.requested, 1);
  assert.equal(result.body.accepted, 1);
  assert.equal(result.body.cancelAvailable, true);
  assert.equal(JSON.stringify(result).includes('机密药品名'), false);
});

test('fh_reminder_debug=off 时不输出 console，也不上报服务端', async () => {
  const { bridge, logs, probes } = loadBridge({ plan: [] });
  bridge._debugEnabled = () => false;
  await bridge.refreshSchedule();
  assert.equal(logs.some(line => line.includes('[FH-REMINDER-DEBUG]')), false);
  assert.equal(probes.length, 0);
});

test('无原生桥时上报 nativeBridge=false，桥晚注入重试有次数', async () => {
  const { bridge, probes } = loadBridge({ withNative: false });
  await bridge.refreshSchedule();
  const event = probes.find(p => p.body.event === 'native_bridge_missing');
  assert.ok(event);
  assert.equal(event.body.nativeBridge, false);
  assert.equal(event.body.retry, 0);
});

test('退出登录上报 schedule_cleared 及取消条数', () => {
  const { bridge, probes, store } = loadBridge({});
  store.set('fh_reminder_schedule', JSON.stringify([{ tag: 'med-1-x', triggerAt: future }]));
  bridge.clearSchedule();
  const event = probes.find(p => p.body.event === 'schedule_cleared');
  assert.ok(event);
  assert.equal(event.body.cancelled, 1);
  assert.equal(event.body.cancelAvailable, true);
});

test('并发对账串行执行，且失败记录不被后续覆盖', async () => {
  const staleTag = 'med-12-2026-12-24-08_00';
  const { bridge, cancellations, store, probes } = loadBridge({
    plan: [], cancelFail: true, scheduleDelay: 20,
  });
  store.set('fh_reminder_schedule', JSON.stringify([{ tag: staleTag, triggerAt: Date.now() - 1000 }]));
  bridge.reconcileSchedule();
  bridge.reconcileSchedule();
  bridge.reconcileSchedule();
  await new Promise(r => setTimeout(r, 120));
  const summary = probes.filter(p => p.body.event === 'schedule_summary');
  assert.equal(summary.length, 2, '3 次触发应合并为 2 轮（执行中 + 排队一次）');
  assert.equal(cancellations.filter(t => t === staleTag).length, 2);
  const kept = JSON.parse(store.get('fh_reminder_schedule'));
  assert.equal(kept.length, 1, '取消失败的记录仍在缓存里');
});

test('点击提醒通知的跳转目标固定为首页，且本地闹钟带有 deepLink', async () => {
  const plan = [
    { tag: 'med-1-2026-11-25-08_15', title: '用药提醒', body: '维生素D', triggerAt: future },
  ];
  const { bridge, scheduled, notifications } = loadBridge({ plan });
  await bridge.refreshSchedule();
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].deepLink, '/#home');
  assert.equal(scheduled[0].url, '/#home');
  assert.equal(scheduled[0].data.url, '/#home');

  bridge._notify('用药提醒', '维生素D 08:15，该吃药了', 'med-1-2026-11-25-08_15');
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].options.url, '/#home');
  assert.equal(notifications[0].options.openUrl, '/#home');
  assert.equal(notifications[0].options.data.url, '/#home');
});
