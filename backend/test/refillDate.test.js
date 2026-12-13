// 开药倒计时「建议开药日」回归：calcRefillDate 是纯函数，直接从源码 eval 出来测。
// 背景（ISSUE #18）：用户反馈「剩余天数始终不变，开药日期会跟着涨」。
// 根因链条：首页 loadContent 没触发 autoConsume → 余量不减 → 天数不变 → 今天+X 的日期天天涨。
// 这里锁住日期函数的两个不变量：用本地日期（不串 UTC），且天数递减时日期保持稳定。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.resolve(__dirname, '../../js/app.js'), 'utf8');
const start = src.indexOf('function calcRefillDate');
assert.notEqual(start, -1, 'js/app.js 里找不到 calcRefillDate');
const endIdx = src.indexOf('function validateMedEndDate');
assert.ok(endIdx > start, '找不到 calcRefillDate 的结尾');
const block = src.slice(start, endIdx);
eval(block + '; global.__f = calcRefillDate;');
const calcDate = global.__f;

test('M6-05 今天 + 30 天 = 30 天后的本地日期', () => {
  assert.equal(calcDate(new Date(2026, 0, 1), 30), '2026-01-31');
});

test('M6-06 跨月：1 月 31 日 + 1 天 = 2 月 1 日', () => {
  assert.equal(calcDate(new Date(2026, 0, 31), 1), '2026-02-01');
});

test('★ M6-07 库存递减时建议日期保持稳定：今天+10 与 明天+9 是同一天', () => {
  const today = new Date(2026, 5, 10);
  const tomorrow = new Date(2026, 5, 11);
  assert.equal(calcDate(today, 10), calcDate(tomorrow, 9));
  assert.equal(calcDate(today, 10), '2026-06-20');
});

test('M6-08 天数为 0 时按最早明天算（Math.max(1,...) 兜底）', () => {
  assert.equal(calcDate(new Date(2026, 5, 10), 0), '2026-06-11');
  assert.equal(calcDate(new Date(2026, 5, 10), -5), '2026-06-11');
});

test('M6-09 天数非数字兜底为 1 天', () => {
  assert.equal(calcDate(new Date(2026, 5, 10), 'abc'), '2026-06-11');
  assert.equal(calcDate(new Date(2026, 5, 10), null), '2026-06-11');
});
