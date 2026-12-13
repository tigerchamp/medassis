// autoConsume 逐日递减回归：不再对每日消耗 Math.floor，小数盒也要扣。
// 背景（ISSUE #18 追问）：1 盒 20 片每天 1 片，剩余天数必须每天 -1，
// 旧实现按整数盒扣减会「每 20 天才掉 20 天」，看起来像阶梯式下降。
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

// 拦截 database 模块，给 controller 注入一个只处理 autoConsume 两条 SQL 的 stub pool
const updates = [];
const DAY = 24 * 60 * 60 * 1000;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const startDate = ymd(new Date(Date.now() - 10 * DAY)); // 用药/入库都从 10 天前开始 → 稳定经历 10 天
const stubPool = {
  query: async (sql, params) => {
    if (/FROM medications m/.test(sql)) {
      return [[{
        id: 'med-1', elder_id: 'elder-1', drug_code: 'CODE1', name: '阿司匹林',
        dose_amount: 1, dose_unit: '片', frequency: 1, times: '["08:00"]',
        start_date: startDate, end_date: null, status: 'active', created_at: startDate + ' 00:00:00',
        unit_capacity: 20, unit_capacity_unit: '片'
      }], []];
    }
    if (/FROM drug_inventory di/.test(sql)) {
      return [[{
        id: 'inv-1', quantity: 1, remaining_quantity: 1,
        current_remaining: 1, last_auto_calc_date: null,
        created_at: startDate + ' 00:00:00', expiry_date: '2027-01-01'
      }], []];
    }
    if (/UPDATE drug_inventory SET remaining_quantity/.test(sql)) {
      updates.push({ sql, params });
      return [{ affectedRows: 1 }, []];
    }
    throw new Error('unexpected SQL: ' + sql);
  }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.includes('config/database')) return { getPool: () => stubPool };
  return originalLoad.apply(this, arguments);
};
const { autoConsume, normalizeRemainingQuantity } = require('../src/controllers/drugController.js');
Module._load = originalLoad;

function mockRes() {
  return {
    json(payload) { this.payload = payload; return this; },
    status() { return this; }
  };
}

test('★ M2.2-09 每天 0.05 盒的消耗不再被 floor 丢掉，余量按小数扣减', async () => {
  updates.length = 0;
  const req = { familyId: 'f1' };
  const res = mockRes();
  await autoConsume(req, res);

  assert.equal(res.payload.totalConsumed > 0, true, '应发生扣减');
  const update = updates.find(u => /remaining_quantity = \?/.test(u.sql));
  assert.ok(update, '应写出余量 UPDATE');
  // dailyConsumption = 1/20 = 0.05 盒/天，9~10 天应扣掉 0.45~0.5 盒
  // 旧实现 Math.floor(0.45)=0 会完全不扣；这里断言小数确实被扣掉了
  assert.ok(update.params[0] > 0 && update.params[0] <= 0.55,
    `余量应按小数逐日扣减，实际 ${update.params[0]}`);
});

test('★ M2.2-10 小数连续扣减 20 天后归零（逐日），不是 20 天一动不动', () => {
  let qty = 1;
  for (let day = 0; day < 20; day++) {
    qty = normalizeRemainingQuantity(Math.max(0, qty - 1 / 20));
  }
  assert.equal(qty, 0);
});
