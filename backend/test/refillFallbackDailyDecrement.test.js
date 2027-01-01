// 首页开药倒计时逐日递减回归（ISSUE #18）。
// 症状：剩余天数恒定（30/30/42），建议开药日 = 今天 + 天数 天天往后涨。
// 根因：autoConsume 可能没扣减库存（无 unit_capacity、单位不一致、接口报错被首页 catch 吞掉），
// 此时余量是静态快照；若直接按余量算天数，天数就卡住。
// 统一模型：时间口径（总天数 - 已用天数）保证每天 -1，库存余量只作上限（手动调低/消耗更快时信余量）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const pagesSource = fs.readFileSync(path.resolve(__dirname, '../../js/pages.js'), 'utf8');
const start = pagesSource.indexOf('const PageHome = {');
const end = pagesSource.indexOf('// ---------- ', start + 10);
assert.ok(start >= 0 && end > start, 'js/pages.js 里找不到 PageHome 区块');
const block = pagesSource.slice(start, end);

// 直接加载线上模型 js/refill.js，保证测试覆盖真实计算函数
const model = require('../../js/refill.js');
model.calcRefillDays = (q, p) => Math.floor(Number(q) * p + 1e-6);

const RealDate = Date;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d, n) => {
    const x = new RealDate(d);
    x.setDate(x.getDate() + n);
    return ymd(x);
};

function makeSandbox({ meds, invs = [], chronicMeds = [], today, autoConsumeError = false }) {
  const refillEl = { innerHTML: '' };
  const els = { homeRefill: refillEl, homeMeds: { innerHTML: '' } };
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [today])); }
    static now() { return new RealDate(today).getTime(); }
  }
  return {
    refillEl,
    sandbox: {
      console: { warn() {}, error(...a) { process.stderr.write('SANDBOX: ' + a.map(x => x && x.stack || x).join(' ') + '\n'); } },
      document: { getElementById: (id) => els[id] || null },
      Date: FakeDate,
      App: {
        state: { currentMemberId: 'u1' },
        getCurrentMember: () => ({ id: 'u1', name: 'jack' }),
        _canModifyCurrent: () => true,
        switchPage() {},
      },
      Api: {
        drugs: {
          autoConsume: async () => {
            if (autoConsumeError) throw new Error('network error');
            return { success: true };
          },
          getChronic: async () => ({ chronicMeds }),
          getAll: async () => ({ drugs: invs }),
        },
        medications: { getAll: async () => ({ medications: meds }) },
        records: { getAll: async () => ({ records: [] }) },
      },
      parseLocal: (s) => { if (!s) return null; const m = String(s).match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/); return m ? new RealDate(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) : model.refillLocalMidnight(s); },
      cleanNumber: (n) => String(n),
      calcRefillDays: (q, p) => Math.floor(Number(q) * p + 1e-6),
      calcRefillDate: () => '2027-01-01',
      calcRefillDaysFromStock: model.calcRefillDaysFromStock,
      calcRefillDateFromModel: model.calcRefillDateFromModel,
      SectionNav: { refresh() {}, bind() {} },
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

async function renderStats({ meds, invs = [], chronicMeds = [], today, autoConsumeError = false }) {
  const { refillEl, sandbox } = makeSandbox({ meds, invs, chronicMeds, today, autoConsumeError });
  vm.createContext(sandbox);
  vm.runInContext(`${block}\nthis.PageHome = PageHome;`, sandbox);
  await sandbox.PageHome.loadContent('u1');
  const items = [];
  const re = /<span[^>]*>([^<]+)<\/span>\s*<span class="badge"[^>]*>剩余 (\d+) 天<\/span>[\s\S]*?建议开药日: <b[^>]*>(\d{4}-\d{2}-\d{2})<\/b>/g;
  let m;
  while ((m = re.exec(refillEl.innerHTML)) !== null) items.push({ name: m[1], daysLeft: Number(m[2]), suggestDate: m[3] });
  return { items, html: refillEl.innerHTML };
}

test('★ 回退分支逐日递减：起始 20 天前、1 盒×30 天 → 应剩 10 天', async () => {
  const { items } = await renderStats({
    meds: [med('碳酸钙片', { quantity: 1, startDate: '2026-11-28' })],
    invs: [],
    today: '2026-12-18T10:00:00',
  });
  assert.equal(items[0].daysLeft, 10, '30 天总量 - 已用 20 天 = 10 天，不能卡在 30 天');
});

test('★ 每天看倒计时天数都 -1、建议日期不往后涨（autoConsume 报错被吞掉也成立）', async () => {
  const start = '2026-11-28';
  const day0 = await renderStats({
    meds: [med('阿莫西林', { quantity: 1, startDate: start })], invs: [],
    today: '2026-12-16T10:00:00', autoConsumeError: true,
  });
  const day2 = await renderStats({
    meds: [med('阿莫西林', { quantity: 1, startDate: start })], invs: [],
    today: '2026-12-18T10:00:00', autoConsumeError: true,
  });
  assert.equal(day0.items[0].daysLeft, 12, '12-16 应剩 30-18=12 天');
  assert.equal(day2.items[0].daysLeft, 10, '12-18 应剩 30-20=10 天');
  assert.equal(day0.items[0].suggestDate, day2.items[0].suggestDate, '建议开药日必须稳定，不能往后漂');
});

test('★ 有单位容量的药同样逐日递减（不依赖 autoConsume 扣减）', async () => {
  const { items } = await renderStats({
    meds: [med('匹伐他汀钙片', { quantity: 3, startDate: '2026-11-28', doseUnit: '片' })],
    invs: [{ id: 'd1', name: '匹伐他汀钙片', quantity: 3, unitCapacity: 14, unitCapacityUnit: '片' }],
    today: '2026-12-18T10:00:00',
  });
  assert.equal(items[0].daysLeft, 22, '3 盒 × 14 天 = 42 天，已用 20 天 → 22 天');
});

test('★ 库存未扣减且 qty > initialQty（同药多次入库/补药）不再跳回静态库存', async () => {
  const start = '2026-11-28';
  const day0 = await renderStats({
    meds: [med('维生素D', { quantity: 1, startDate: start })],
    invs: [{ id: 'd1', name: '维生素D', quantity: 3, byElder: [{ elderId: 'u1', quantity: 3 }] }],
    today: '2026-12-16T10:00:00',
  });
  const day2 = await renderStats({
    meds: [med('维生素D', { quantity: 1, startDate: start })],
    invs: [{ id: 'd1', name: '维生素D', quantity: 3, byElder: [{ elderId: 'u1', quantity: 3 }] }],
    today: '2026-12-18T10:00:00',
  });
  assert.equal(day0.items[0].daysLeft, 12);
  assert.equal(day2.items[0].daysLeft, 10, '必须逐日 -1，不能因为 3>1 就卡在 90 天');
  assert.equal(day0.items[0].suggestDate, day2.items[0].suggestDate);
});

test('★ 用户手动调低余量时信库存（不会被时间口径抬回高天数）', async () => {
  const { items } = await renderStats({
    meds: [med('维生素D', { quantity: 3, startDate: '2026-11-28' })],
    invs: [{ id: 'd1', name: '维生素D', quantity: 3, byElder: [{ elderId: 'u1', quantity: 0.4 }] }],
    today: '2026-12-18T10:00:00',
  });
  assert.equal(items[0].daysLeft, 12, '0.4 盒 × 30 天 = 12 天，低于时间口径 70 天，应信库存');
});

test('★ 旧计划缺 startDate 时按 createdAt 兜底递减', async () => {
  const d = await renderStats({
    meds: [med('钙片', { quantity: 1, startDate: null, createdAt: '2026-11-28 09:00:00' })],
    invs: [],
    today: '2026-12-18T10:00:00',
  });
  assert.equal(d.items[0].daysLeft, 10, '缺 startDate 不能卡在 30 天');
});

test('★ startDate/createdAt 全无效也不抛异常吞掉倒计时区块', async () => {
  const { html } = await renderStats({
    meds: [med('钙片', { startDate: 'bad-date', createdAt: 'bad-date' })],
    invs: [],
    today: '2026-12-18T10:00:00',
  });
  assert.match(html, /开药倒计时/, '异常保护：区块必须渲染');
});

test('★ 短期处方（有 endDate）仍按处方结束日逐日递减', async () => {
  const d = await renderStats({
    meds: [med('阿莫西林', { startDate: '2026-12-01', endDate: '2026-12-28' })],
    invs: [],
    today: '2026-12-18T10:00:00',
  });
  assert.equal(d.items[0].daysLeft, 10, '12-18 到 12-28 剩 10 天');
});

test('★ 剂量单位与包装单位不一致不做跨单位换算，退回每盒约 30 天', async () => {
  const d = await renderStats({
    meds: [med('二甲双胍', { quantity: 2, startDate: '2026-11-28', doseAmount: 500, doseUnit: 'mg' })],
    invs: [{ id: 'd1', name: '二甲双胍', quantity: 2, unitCapacity: 20, unitCapacityUnit: '片' }],
    today: '2026-12-18T10:00:00',
  });
  // 2 盒 × 30 天 = 60 天，已用 20 天 → 40 天；不能把 500mg 当 500 片算出 3 天/盒
  assert.equal(d.items[0].daysLeft, 40, '单位不一致时应按每盒约 30 天估算');
});

test('★ 长期用药分支同样逐日递减（autoConsume 未扣减/报错也不卡住）', async () => {
  const start = '2026-11-28';
  const base = {
    meds: [med('碳酸钙片', { quantity: 3, startDate: start, doseUnit: '片' })],
    invs: [{ id: 'd1', name: '碳酸钙片', quantity: 3, unitCapacity: 14, unitCapacityUnit: '片' }],
    chronicMeds: [{
      drugName: '碳酸钙片', elderId: 'u1',
      drug: {
        name: '碳酸钙片', drugCode: 'C1', quantity: 3, unitCapacity: 14,
        unitCapacityUnit: '片', specDosageUnit: 'mg',
        createdAt: start + ' 00:00:00',
      }
    }],
    autoConsumeError: true,
  };
  const day0 = await renderStats({ ...base, today: '2026-12-16T10:00:00' });
  const day2 = await renderStats({ ...base, today: '2026-12-18T10:00:00' });
  assert.match(day0.html, /基于长期用药/);
  assert.equal(day0.items[0].daysLeft, 24, '42 - 18 = 24 天');
  assert.equal(day2.items[0].daysLeft, 22, '42 - 20 = 22 天');
  assert.equal(day0.items[0].suggestDate, day2.items[0].suggestDate, '长期用药分支建议日期也必须稳定');
});

test('★ 长期用药分支手动调低余量时信库存（不被时间口径抬回）', async () => {
  const { items } = await renderStats({
    meds: [med('碳酸钙片', { quantity: 3, startDate: '2026-11-28', doseUnit: '片' })],
    invs: [],
    chronicMeds: [{
      drugName: '碳酸钙片', elderId: 'u1',
      drug: { name: '碳酸钙片', quantity: 0.5, unitCapacity: 14, unitCapacityUnit: '片', createdAt: '2026-11-28 00:00:00' }
    }],
    today: '2026-12-18T10:00:00',
  });
  assert.equal(items[0].daysLeft, 7, '0.5 盒 × 14 天 = 7 天，低于时间口径 22 天，应信库存');
});

test('★ 模型不变量：处于递减区间的每一天，简单库存换算日期 == 统一模型日期', () => {
  const start = new RealDate(2026, 10, 28);
  const totalDays = 42;
  let lastDate = null;
  for (let i = 0; i <= 60; i++) {
    const today = new RealDate(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const daysUsed = i;
    // 模拟 autoConsume 逐日扣减后的余量（按 14 天/盒）
    const qty = Math.max(0, 3 - i / 14);
    const days = model.calcRefillDaysFromStock(qty, 14, daysUsed, totalDays);
    const date = model.calcRefillDateFromModel(today, days);
    const simpleDate = model.calcRefillDateFromModel(today, model.calcRefillDays(qty, 14));
    if (days > 0) assert.equal(date, simpleDate, `第 ${i} 天统一模型与简单库存换算应一致`);
    assert.equal(days, Math.max(0, totalDays - i), `第 ${i} 天应严格 -1`);
    if (i > 0 && i < 42) assert.equal(date, lastDate, `第 ${i} 天建议开药日应保持 ${lastDate}`);
    lastDate = date;
  }
});
