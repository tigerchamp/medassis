/**
 * 手动添加成员的入参校验（Issue #3 附带项）
 *
 * 背景：手动添加成员绕过了注册/邀请码，等于一条「不带任何校验的建档入口」——
 * 空白姓名、同名重复、超出家庭成员上限都能过，全靠前端拦。
 * 这三个校验必须在服务端，因为接口是公开的，前端 trim 和防连点都只是体验层。
 *
 * 另外 GET /elders 要把「当前家庭组内的管理员身份」下发（amFamilyAdmin），
 * 前端据此决定按钮显隐，别再拿全局 users.role 兜底（注册即 admin，进别人家会误显示）。
 *
 * 本测试用内存 fakePool 顶上 getPool()，不需要 MySQL。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fakePool, db } = require('../src/mock/fakePool.js');

require.cache[require.resolve('../src/config/database.js')] = {
  exports: { getPool: () => fakePool }
};
const { addElder, getElders } = require('../src/controllers/elderController.js');
const { countFamilyMembers, FAMILY_MEMBER_LIMIT } = require('../src/utils/familyAccess.js');

const FAM = 'fam-home';
const OTHER_FAM = 'fam-other';

function setup(manualCount = 1) {
  db.families = [{ id: FAM, name: '家', invite_code: 'AAA111' }];
  db.users = [
    { id: 'u-admin', name: '管理员', phone: '13800000001', role: 'admin', family_id: FAM },
    { id: 'u-member', name: '普通成员', phone: '13800000002', role: 'member', family_id: FAM },
    // 全局 admin，但在本家庭组里只是 member：前后端口径不一致就是被这种账号暴露的
    { id: 'u-global-admin', name: '别家管理员', phone: '13800000003', role: 'admin', family_id: FAM }
  ];
  db.user_families = [
    { id: 'uf1', user_id: 'u-admin', family_id: FAM, role: 'admin' },
    { id: 'uf2', user_id: 'u-member', family_id: FAM, role: 'member' },
    { id: 'uf3', user_id: 'u-global-admin', family_id: FAM, role: 'member' }
  ];
  db.elders = [
    { id: 'e-self-admin', family_id: FAM, user_id: 'u-admin', name: '管理员', relation: 'self' },
    { id: 'e-self-global', family_id: FAM, user_id: 'u-global-admin', name: '别家管理员', relation: 'self' }
  ];
  for (let i = 0; i < manualCount; i++) {
    db.elders.push({ id: `e-manual-${i}`, family_id: FAM, user_id: null, name: `老人${i}`, relation: 'parent' });
  }
  db.records = [];
  db.medications = [];
  db.member_authorizations = [];
}

function callAdd(body, user = db.users[0], familyId = FAM) {
  return new Promise((resolve) => {
    const res = {
      code: 200,
      body: null,
      json(b) { this.body = b; resolve(this); },
      status(c) { this.code = c; return this; }
    };
    addElder({ body, familyId, user }, res)
      .catch(err => { res.code = 500; res.body = { error: err.message }; resolve(res); });
  });
}

function callGetElders(user, familyId = FAM) {
  return new Promise((resolve) => {
    const res = {
      code: 200,
      body: null,
      json(b) { this.body = b; resolve(this); },
      status(c) { this.code = c; return this; }
    };
    getElders({ familyId, user }, res)
      .catch(err => { res.code = 500; res.body = { error: err.message }; resolve(res); });
  });
}

test('M1.2-11 ★ 空白姓名被服务端拦下，不建档案', async () => {
  setup();
  const before = db.elders.length;
  for (const name of ['   ', '\t\n', '', null, undefined]) {
    const res = await callAdd({ name });
    assert.equal(res.code, 400, `name=${JSON.stringify(name)} 应被拒`);
  }
  assert.equal(db.elders.length, before, '一条档案都不该落库');
});

test('M1.2-12 ★ 同一家庭组内同名成员不重复建档', async () => {
  setup();
  const first = await callAdd({ name: '奶奶' });
  assert.equal(first.code, 200);
  const again = await callAdd({ name: '奶奶' });
  assert.equal(again.code, 409);
  assert.match(again.body.error, /同名/);
  assert.equal(db.elders.filter(e => e.name === '奶奶').length, 1);
});

test('M1.2-13 姓名前后空白会 trim 后入库，头像取首字', async () => {
  setup();
  const res = await callAdd({ name: '  爷爷  ' });
  assert.equal(res.code, 200);
  assert.equal(res.body.elder.name, '爷爷');
  assert.equal(res.body.elder.avatar, '爷');
});

test('M1.2-14 ★ 手动添加也受家庭成员上限限制', async () => {
  // 先把家庭组塞满：1 位注册成员（管理员）+ 9 位手动成员
  setup(0);
  db.user_families = db.user_families.slice(0, 1);
  for (let i = 1; i < FAMILY_MEMBER_LIMIT; i++) {
    db.elders.push({ id: `fill-${i}`, family_id: FAM, user_id: null, name: `填充${i}`, relation: 'parent' });
  }
  assert.equal(await countFamilyMembers(fakePool, FAM), FAMILY_MEMBER_LIMIT);

  const res = await callAdd({ name: '多出来的人' });
  assert.equal(res.code, 403);
  assert.match(res.body.error, /上限/);
  assert.equal(db.elders.filter(e => e.name === '多出来的人').length, 0);
});

test('M1.2-15 人数口径 = 注册成员 + 手动成员', async () => {
  setup(2); // 3 个注册成员 + 2 个手动成员
  assert.equal(await countFamilyMembers(fakePool, FAM), 5);
  assert.equal(await countFamilyMembers(fakePool, OTHER_FAM), 0);
  assert.equal(await countFamilyMembers(fakePool, null), 0);
});

test('M1.2-16 ★ amFamilyAdmin 按家庭组角色下发：全局 admin 进别人家当 member 时为 false', async () => {
  setup();
  const admin = await callGetElders(db.users[0]);
  assert.equal(admin.body.amFamilyAdmin, true, '本家庭组 admin 应为 true');

  const globalAdmin = await callGetElders(db.users[2]);
  assert.equal(globalAdmin.body.amFamilyAdmin, false,
    '全局 users.role=admin 但本家庭组是 member，必须为 false，否则前端会显示「添加成员」按钮');

  const member = await callGetElders(db.users[1]);
  assert.equal(member.body.amFamilyAdmin, false);
});

test('M1.2-17 非管理员不能调添加成员接口', async () => {
  setup();
  const res = await callAdd({ name: '张三' }, db.users[1]);
  assert.equal(res.code, 403);
  assert.equal(db.elders.filter(e => e.name === '张三').length, 0);
});
