// 首页「开药倒计时」渲染回归：用药计划回退分支里曾引用已删除的 memberMap，
// 抛 ReferenceError 后整个 loadContent 中断，homeRefill 不会被赋值，倒计时区块整块消失。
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

const refillEl = { innerHTML: '' };
const medsEl = { innerHTML: '' };
const els = { homeRefill: refillEl, homeMeds: medsEl };

const sandbox = {
  console: { warn() {}, error() {} },
  document: { getElementById: (id) => els[id] || null },
  App: {
    state: { currentMemberId: 'u1' },
    getCurrentMember: () => ({ id: 'u1', name: 'jack' }),
    _canModifyCurrent: () => true,
    switchPage() {},
  },
  Api: {
    drugs: {
      autoConsume: async () => ({ success: true }),
      getChronic: async () => ({ chronicMeds: [] }), // 无长期用药 → 走用药计划回退分支（出问题的分支）
      getAll: async () => ({ drugs: [{ id: 'd1', name: '阿司匹林肠溶片', quantity: 1 }] }),
    },
    medications: {
      getAll: async () => ({
        medications: [{
          id: 'm1', name: '阿司匹林肠溶片', elderId: 'u1', status: 'active',
          doseAmount: 1, doseUnit: '片', times: ['08:00'], quantity: 1,
          startDate: '2026-12-01',
        }],
      }),
    },
    records: { getAll: async () => ({ records: [] }) },
  },
  parseLocal: (s) => (s ? new Date(s) : null),
  cleanNumber: (n) => String(n),
  calcRefillDays: (q, p) => Math.floor(q * p),
  calcRefillDate: () => '2027-01-01',
};

vm.createContext(sandbox);
vm.runInContext(`${block}\nthis.PageHome = PageHome;`, sandbox);

test('用药计划回退分支仍能渲染出开药倒计时区块', async () => {
  await sandbox.PageHome.loadContent('u1');
  assert.match(refillEl.innerHTML, /开药倒计时/, '倒计时区块应渲染，而不是空白');
  assert.match(refillEl.innerHTML, /基于用药计划/, '应标注数据来自用药计划回退分支');
  assert.doesNotMatch(refillEl.innerHTML, /memberMap/, '渲染结果不应残留调试变量');
});
