// 首页开药倒计时「基于用药计划」回退分支逐日递减回归（ISSUE #18 复现）。
// 截图里剩余天数 30/30/42 两天不变、建议日期从 01-15 涨到 01-17：
// 根因是回退分支的 qty 取的是用药计划的 quantity（开药时的静态快照，autoConsume 不扣它），
// 而 192c1a4 又删掉了「起始日至今」的 daysUsed 递减，天数就恒等于 qty×packDays。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.resolve(__dirname, '../../js/pages.js'), 'utf8');
const start = source.indexOf('const PageHome = {');
const end = source.indexOf('// ---------- ', start + 10);
assert.ok(start >= 0 && end > start, 'js/pages.js 里找不到 PageHome 区块');
const block = source.slice(start, end);

function makeSandbox({ meds, invs = [], today, autoConsumeCalls, autoConsumeFail }) {
  const refillEl = { innerHTML: '' };
  const els = { homeRefill: refillEl, homeMeds: { innerHTML: '' } };
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [today])); }
    static now() { return new RealDate(today).getTime(); }
  }
  return {
    refillEl,
    sandbox: {
      console: { warn() {}, error() {} },
      document: { getElementById: (id) => els[id] || null },
      Date: FakeDate,
      Number,
      Math,
      App: {
        state: { currentMemberId: 'u1' },
        getCurrentMember: () => ({ id: 'u1', name: 'jack' }),
        _canModifyCurrent: () => true,
        switchPage() {},
      },
      Api: {
        drugs: {
          autoConsume: async () => {
            if (autoConsumeCalls) autoConsumeCalls.push(1);
            if (autoConsumeFail) throw new Error('autoConsume failed');
            return { success: true };
          },
          getChronic: async () => ({ chronicMeds: [] }), // 走用药计划回退分支
          getAll: async () => ({ drugs: invs }),
        },
        medications: { getAll: async () => ({ medications: meds }) },
        records: { getAll: async () => ({ records: [] }) },
      },
      parseLocal: (s) => (s ? new RealDate(s) : null),
      cleanNumber: (n) => String(n),
      calcRefillDays: (q, p) => Math.floor(Number(q) * p + 1e-6),
      calcRefillDate: (d, days) => {
        const x = new RealDate(d);
        x.setDate(x.getDate() + days);
        return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
      },
    },
  };
}

function med(name, extra = {}) {
  return {
    id: 'm-' + name, name, elderId: 'u1', status: 'active',
    doseAmount: 1, doseUnit: '片', times: ['08:00'], quantity: 1,
    ...extra,
  };
}

async function daysLeftFor({ meds, invs = [], today, start, autoConsumeCalls, autoConsumeFail }) {
  const { refillEl, sandbox } = makeSandbox({
    meds, invs, today, autoConsumeCalls, autoConsumeFail,
  });
  vm.createContext(sandbox);
  vm.runInContext(`${block}\nthis.PageHome = PageHome;`, sandbox);
  await sandbox.PageHome.loadContent('u1');
  const ms = [...refillEl.innerHTML.matchAll(/剩余 (\d+) 天/g)].map(x => x[1]);
  return ms.length ? ms.map(Number) : null;
}

test('★ 回退分支逐日递减：起始 20 天前、1 盒×30 天 → 应剩 10 天', async () => {
  const today = '2026-12-18T10:00:00';
  const start = '2026-11-28';
  const d = await daysLeftFor({
    meds: [med('碳酸钙片', { quantity: 1, startDate: start })],
    // 无单位容量 → packDays 默认 30；即使药箱有实时余量，回退分支也应随时间递减
    invs: [],
    today, start,
  });
  assert.equal(d[0], 10, '30 天总量 - 已用 20 天 = 10 天，不能卡在 30 天');
});

test('★ 每天看倒计时天数都 -1、建议日期不往后涨', async () => {
  const start = '2026-11-28';
  const day0 = await daysLeftFor({
    meds: [med('阿莫西林', { quantity: 1, startDate: start })], invs: [],
    today: '2026-12-16T10:00:00', start,
  });
  const day2 = await daysLeftFor({
    meds: [med('阿莫西林', { quantity: 1, startDate: start })], invs: [],
    today: '2026-12-18T10:00:00', start,
  });
  assert.equal(day0[0], 12, '12-16 应剩 30-18=12 天');
  assert.equal(day2[0], 10, '12-18 应剩 30-20=10 天');
  assert.equal(day0[0] - day2[0], 2, '过了两天天数必须减 2，不能不变');
});

test('★ 有单位容量的药同样逐日递减（不依赖 autoConsume 扣减）', async () => {
  const d = await daysLeftFor({
    meds: [med('匹伐他汀钙片', { quantity: 3, startDate: '2026-11-28' })],
    invs: [{ id: 'd1', name: '匹伐他汀钙片', quantity: 3, unitCapacity: 14, unitCapacityUnit: '片' }],
    today: '2026-12-18T10:00:00',
    start: '2026-11-28',
  });
  // 3 盒 × 14 天 = 42 天，已用 20 天 → 22 天
  assert.equal(d[0], 22, '42-20=22 天，不能卡在 42 天');
});

test('★ 补药后实时库存高于初始快照时按实时余量算，不被时间口径压低', async () => {
  const d = await daysLeftFor({
    meds: [med('维生素D', { quantity: 1, startDate: '2026-11-28' })],
    invs: [{ id: 'd1', name: '维生素D', quantity: 3, byElder: [{ elderId: 'u1', quantity: 3 }] }],
    today: '2026-12-18T10:00:00',
    start: '2026-11-28',
  });
  // 用户补药到 3 盒，按实时余量 3×30=90 天，不能用初始 1 盒减去已用 20 天=10 天
  assert.equal(d[0], 90, '补药后应信实时库存余量');
});

test('★ autoConsume 报错被吞掉时回退分支仍逐日递减（ISSUE #18 线上复现）', async () => {
  const calls = [];
  const day0 = await daysLeftFor({
    meds: [
      med('碳酸钙片', { quantity: 1, startDate: '2026-12-16' }),
      med('匹伐他汀钙片', { quantity: 3, startDate: '2026-12-16' }),
    ],
    invs: [
      { id: 'd1', name: '匹伐他汀钙片', quantity: 3, unitCapacity: 14, unitCapacityUnit: '片' },
    ],
    today: '2026-12-30T08:37:00',
    autoConsumeCalls: calls,
    autoConsumeFail: true,
  });
  const day2 = await daysLeftFor({
    meds: [
      med('碳酸钙片', { quantity: 1, startDate: '2026-12-16' }),
      med('匹伐他汀钙片', { quantity: 3, startDate: '2026-12-16' }),
    ],
    invs: [
      { id: 'd1', name: '匹伐他汀钙片', quantity: 3, unitCapacity: 14, unitCapacityUnit: '片' },
    ],
    today: '2027-01-01T08:37:00',
    autoConsumeCalls: calls,
    autoConsumeFail: true,
  });
  assert.equal(calls.length, 2, '首页应始终调用 autoConsume');
  assert.deepEqual(day0, [16, 28], '12-30 碳酸钙片 16 天、匹伐他汀 28 天，不是 30/42 天');
  assert.deepEqual(day2, [14, 26], '两天后各减 2 天，建议开药日不往后涨');
});

test('★ 旧用药计划缺 startDate 时按 createdAt 递减，不卡住', async () => {
  const d = await daysLeftFor({
    meds: [med('匹伐他汀钙片', { quantity: 3, startDate: null, createdAt: '2026-12-10T10:00:00' })],
    invs: [{ id: 'd1', name: '匹伐他汀钙片', quantity: 3, unitCapacity: 14, unitCapacityUnit: '片' }],
    today: '2026-12-30T08:37:00',
  });
  assert.equal(d[0], 23, '42 天 - 已用 19 天 = 23 天，不能卡在 42 天');
});
