const test = require('node:test');
const assert = require('node:assert/strict');
const { DRUG_CATEGORIES, OTHER, classifyDrug, normalizeCategory } = require('../src/utils/drugCategory');

test('分类总数控制在 10 个以内', () => {
  assert.ok(DRUG_CATEGORIES.length <= 10, `实际分类数 ${DRUG_CATEGORIES.length}`);
  assert.ok(DRUG_CATEGORIES.includes(OTHER));
});

test('已合并/移除的分类不再出现在分类列表中', () => {
  const removed = [
    '降脂药', '心血管用药', '抗病毒药', '感冒用药', '止咳化痰', '解热镇痛',
    '皮肤用药', '五官用药', '儿科用药', '妇科用药', '补益营养',
    '维生素矿物质', '抗肿瘤药', '消毒护理', '激素与内分泌', '泌尿与前列腺'
  ];
  for (const cat of removed) {
    assert.ok(!DRUG_CATEGORIES.includes(cat), `${cat} 不应作为独立分类`);
  }
  assert.ok(DRUG_CATEGORIES.includes('心脑血管'));
  assert.ok(DRUG_CATEGORIES.includes('感冒呼吸道'));
});

test('抗病毒/感冒/止咳化痰/解热镇痛统一归入感冒呼吸道', () => {
  const names = [
    '奥司他韦胶囊', '抗病毒口服液', '连花清瘟胶囊', '小儿氨酚黄那敏颗粒',
    '氨溴索口服液', '右美沙芬片', '布洛芬缓释胶囊', '对乙酰氨基酚片'
  ];
  for (const name of names) {
    assert.equal(classifyDrug({ name }), '感冒呼吸道', name);
  }
});

test('心血管与降脂药统一归入心脑血管', () => {
  for (const name of ['阿司匹林肠溶片', '硝酸甘油片', '阿托伐他汀钙片', '瑞舒伐他汀钙片']) {
    assert.equal(classifyDrug({ name }), '心脑血管', name);
  }
});

test('常见慢病分类保持独立', () => {
  assert.equal(classifyDrug({ name: '硝苯地平缓释片' }), '降压药');
  assert.equal(classifyDrug({ name: '二甲双胍片' }), '降糖药');
  assert.equal(classifyDrug({ name: '阿莫西林胶囊' }), '抗菌消炎');
  assert.equal(classifyDrug({ name: '氯雷他定片' }), '抗过敏药');
  assert.equal(classifyDrug({ name: '奥美拉唑肠溶胶囊' }), '肠胃用药');
  assert.equal(classifyDrug({ name: '氨基葡萄糖胶囊' }), '风湿骨痛');
  assert.equal(classifyDrug({ name: '褪黑素片' }), '镇静助眠');
});

test('已移除分类的旧数据归一化到新分类', () => {
  assert.equal(normalizeCategory('降脂药'), '心脑血管');
  assert.equal(normalizeCategory('感冒用药'), '感冒呼吸道');
  assert.equal(normalizeCategory('止咳化痰'), '感冒呼吸道');
  assert.equal(normalizeCategory('解热镇痛'), '感冒呼吸道');
  assert.equal(normalizeCategory('抗病毒药'), '感冒呼吸道');
  assert.equal(classifyDrug({ name: '某药', category: '降脂药' }), '心脑血管');
  assert.equal(classifyDrug({ name: '某药', category: '感冒用药' }), '感冒呼吸道');
});

test('维生素等不常用药品归入其他', () => {
  assert.equal(classifyDrug({ name: '维生素D滴剂' }), OTHER);
  assert.equal(classifyDrug({ name: '炉甘石洗剂' }), OTHER);
  assert.equal(classifyDrug({ name: '某某药' }), OTHER);
});
