/**
 * fetchInfo 回归：写库 SQL 不能带上 drugs 表不存在的列。
 *
 * 背景（Issue #10）：ShowAPI 返回用法用量字段 yfyl，但 drugs 表只有 description，
 * fetchInfo 多写了一个 yfyl 列，线上直接报 Unknown column，说明书始终拿不到。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const controllerPath = path.resolve(__dirname, '../src/controllers/drugLibraryController.js');
const source = fs.readFileSync(controllerPath, 'utf8');
const updateSql = source.match(/UPDATE drugs[\s\S]*?WHERE code = \?/)?.[0] || '';

test('fetchInfo 写库 SQL 不包含 yfyl 列', () => {
  assert.ok(updateSql, '应能找到 fetchInfo 中的 UPDATE drugs 语句');
  assert.ok(!/\byfyl\b/.test(updateSql), `UPDATE 不应包含 yfyl 列: ${updateSql}`);
  assert.match(updateSql, /SET type1 = \?, syz = \?, jx = \?, wyy = \?, fl = \?, description = \?, description_fetched_at = \?/);
});
