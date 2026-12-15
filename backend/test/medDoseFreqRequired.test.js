// 用药计划「每次剂量 / 每日次数」必填回归（Issue #36）
// 添加/编辑用药计划时这两个字段必须是必填项：label 带 *，保存前拦一道。
// validateMedDoseAndFreq 是纯函数，直接从源码 eval 出来测，避免引入 jsdom。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appSrc = fs.readFileSync(path.resolve(__dirname, '../../js/app.js'), 'utf8');
const pagesSrc = fs.readFileSync(path.resolve(__dirname, '../../js/pages.js'), 'utf8');

const start = appSrc.indexOf('function validateMedDoseAndFreq');
assert.notEqual(start, -1, 'js/app.js 里找不到 validateMedDoseAndFreq');
const endIdx = appSrc.indexOf('\n}', start);
assert.ok(endIdx > start, '找不到 validateMedDoseAndFreq 的结尾');
eval(appSrc.slice(start, endIdx + 2) + '; global.__v = validateMedDoseAndFreq;');
const validate = global.__v;

test('剂量和次数都填了 → 通过', () => {
  assert.equal(validate('5', '2'), '');
  assert.equal(validate(5, 2), '');
  assert.equal(validate('0.5', '4'), '');
});

test('★ 每次剂量留空 → 报错并提示填剂量', () => {
  const msg = validate('', '2');
  assert.ok(msg.includes('每次剂量'), msg);
  assert.ok(validate(null, '2').includes('每次剂量'));
  assert.ok(validate('   ', '2').includes('每次剂量'));
});

test('★ 每日次数留空 → 报错并提示填次数', () => {
  const msg = validate('5', '');
  assert.ok(msg.includes('每日次数'), msg);
  assert.ok(validate('5', null).includes('每日次数'));
  assert.ok(validate('5', '   ').includes('每日次数'));
});

test('剂量必须大于 0，非数字也算没填', () => {
  assert.ok(validate('0', '2').includes('每次剂量'));
  assert.ok(validate('-1', '2').includes('每次剂量'));
  assert.ok(validate('abc', '2').includes('每次剂量'));
});

test('每日次数只能是 1~4 的整数', () => {
  assert.ok(validate('5', '0').includes('每日次数'));
  assert.ok(validate('5', '5').includes('每日次数'));
  assert.ok(validate('5', '1.5').includes('每日次数'));
  assert.ok(validate('5', 'ab').includes('每日次数'));
});

test('添加/编辑用药计划的三个表单都标了必填 *', () => {
  // 「添加用药计划」页
  assert.match(pagesSrc, /<label>每次剂量 \*<\/label>[\s\S]{0,200}?id="medDoseAmount"/);
  assert.match(pagesSrc, /<label>每日次数 \*<\/label><input id="medFreq"/);
  // 「用药安排」页内联添加表单
  assert.match(pagesSrc, /<label class="form-label">每次剂量 \*<\/label>[\s\S]{0,200}?id="\$\{p\}DoseAmount"/);
  assert.match(pagesSrc, /<label class="form-label">每日次数 \*<\/label><input class="form-input" id="\$\{p\}Freq"/);
  // 编辑用药计划表单
  assert.match(pagesSrc, /<label class="form-label">每次剂量 \*<\/label>[\s\S]{0,200}?value="\$\{m\.doseAmount/);
  assert.match(pagesSrc, /<label class="form-label">每日次数 \*<\/label><input class="form-input" id="\$\{p\}Freq"[^>]*value="\$\{freq\}"/);
});

test('三个保存入口都在提交前调了 validateMedDoseAndFreq', () => {
  // 添加用药计划页（App.saveMed）
  assert.match(appSrc, /validateMedDoseAndFreq\(document\.getElementById\('medDoseAmount'\)\?\.value, document\.getElementById\('medFreq'\)\?\.value\)/);
  // 用药安排页内联添加（PageMedEdit.saveAdd）
  assert.match(pagesSrc, /const doseErr = validateMedDoseAndFreq\(doseAmountVal, freqRaw\);\s*\n\s*if \(doseErr\) \{ App\.toast\(doseErr\); return; \}/);
  // 编辑用药计划（PageMedEdit.saveEdit）
  assert.match(pagesSrc, /const doseErr = validateMedDoseAndFreq\(doseAmount, frequency\);\s*\n\s*if \(doseErr\) \{ App\.toast\(doseErr\); return; \}/);
});
