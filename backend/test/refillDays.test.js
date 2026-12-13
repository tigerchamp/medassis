// 开药倒计时「剩余天数」回归：calcRefillDays 是纯函数，直接从源码 eval 出来测。
// 背景：用户把某长期药余量改成 5，首页倒计时却仍显示「剩余 0 天」。
// 根因：原公式 daysLeft = qty*packDays - daysUsed，daysUsed 是「用药起始日至今」，
// 长期药起始日早、daysUsed 远大于库存天数，于是余量改多大都算成 0。
// 现在余量是「当前剩余库存」，天数 = qty * packDays，不再减 daysUsed。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.resolve(__dirname, '../../js/app.js'), 'utf8');
const start = src.indexOf('function calcRefillDays');
assert.notEqual(start, -1, 'js/app.js 里找不到 calcRefillDays');
const endIdx = src.indexOf('function validateMedEndDate');
assert.ok(endIdx > start, '找不到 calcRefillDays 的结尾');
const block = src.slice(start, endIdx);
eval(block + '; global.__f = calcRefillDays;');
const calc = global.__f;

// 复刻「旧公式」用于对比，证明新公式修好了 bug
const oldFormula = (qty, packDays, daysUsed) => (qty <= 0 ? 0 : Math.max(0, qty * packDays - daysUsed));

test('M2.2-01 正常：余量 5 盒、每盒 30 天 → 150 天', () => {
  assert.equal(calc(5, 30), 150);
});

test('M2.2-02 余量为 0 → 0 天', () => {
  assert.equal(calc(0, 30), 0);
});

test('M2.2-03 ★ 关键回归：长期药起始日早（daysUsed 很大）也不该再算成 0 天', () => {
  const qty = 5, packDays = 30, daysUsed = 400; // 吃了一年多
  // 旧公式：max(0, 150 - 400) = 0  → 这是用户看到的 bug
  assert.equal(oldFormula(qty, packDays, daysUsed), 0);
  // 新公式：只按当前剩余库存算 → 150
  assert.equal(calc(qty, packDays), 150);
});

test('M2.2-04 余量为负 → 0 天（不出现负数天数）', () => {
  assert.equal(calc(-3, 30), 0);
});

test('M2.2-05 小数向下取整', () => {
  assert.equal(calc(1, 30.4), 30);
});

test('★ M2.2-07 逐日递减：1 盒 20 片每天 1 片，余量每天 -0.05 盒 → 天数每天 -1', () => {
  // 1 盒 = 20 天，每天扣 1/20 盒 = 0.05；天数应从 20 逐日变成 19、18、17……
  let qty = 1;
  const perDay = 0.05;
  const packDays = 20;
  assert.equal(calc(qty, packDays), 20);
  for (let day = 19; day >= 0; day--) {
    qty = Math.round((qty - perDay) * 1000) / 1000; // 模拟后端 3 位小数落库
    assert.equal(calc(qty, packDays), day, `第 ${20 - day} 天后应剩 ${day} 天，实际 ${calc(qty, packDays)}`);
  }
});

test('★ M2.2-08 阶梯跳变回归：整数余量下每盒 20 天会一次掉 20 天（旧模型），小数余量不会', () => {
  // 旧模型：余量只能是整数盒 → 1 盒变 0 盒时天数从 20 直接掉到 0
  const oldDays = (qty) => Math.floor(qty) * 20;
  assert.equal(oldDays(1), 20);
  assert.equal(oldDays(0.95), 0); // 阶梯跳变（bug）
  // 新模型：小数余量 → 19 天
  assert.equal(calc(0.95, 20), 19);
});

test('M2.2-06 非数字输入兜底为 0', () => {
  assert.equal(calc('abc', 30), 0);
  assert.equal(calc(null, 30), 0);
});
