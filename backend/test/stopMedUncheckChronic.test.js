// 停用用药计划时同步取消长期用药勾选（纯函数，不需要 MySQL）
//
// 背景：长期用药保存会把勾选过的药恢复/新建成 active 计划。
// 只在用药计划里把药改成 ended，长期用药仍勾着，下次保存长期用药又会被加回来。
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildUncheckChronicSqlForMedication } = require('../src/controllers/drugController.js');

test('停用计划时按 drug_code + 服药人取消长期用药勾选', () => {
  const q = buildUncheckChronicSqlForMedication({
    family_id: 'f1', elder_id: 'e1', drug_code: 'CODE001', name: '二甲双胍'
  });
  assert.ok(q, '应生成 UPDATE');
  assert.ok(q.sql.includes('UPDATE chronic_medications'), '应更新长期用药表');
  assert.ok(q.sql.includes('cm.drug_code = ?'), '优先按 drug_code 匹配');
  assert.ok(q.sql.includes('cm.elder_id = ?') && q.sql.includes('di.elder_id = ?'),
    '必须限定当前服药人（含历史数据按库存归属兜底）');
  assert.deepEqual(q.params, ['f1', 'e1', 'e1', 'CODE001']);
});

test('没有 drug_code 时退回按药品名匹配', () => {
  const q = buildUncheckChronicSqlForMedication({
    family_id: 'f1', elder_id: 'e1', drug_code: null, name: '感冒灵颗粒'
  });
  assert.ok(q.sql.includes('cm.drug_name = ?'), '应按药名匹配');
  assert.deepEqual(q.params, ['f1', 'e1', 'e1', '感冒灵颗粒']);
});

test('药名和编码都缺失时不生成 UPDATE，避免误清全部长期用药', () => {
  const q = buildUncheckChronicSqlForMedication({ family_id: 'f1', elder_id: 'e1' });
  assert.equal(q, null);
});
