/**
 * 供提醒通道复用的「首页开药倒计时」数据读取，口径与 drugController.getDrugs / getChronicMeds 一致。
 * 只返回当前登录者本人（含其名下无账号成员）的用药，避免给家人推送别人的开药提醒。
 */
'use strict';

const { getPool } = require('../config/database');
const { selfReminderFilter } = require('../utils/familyAccess');
const { buildRefillStats } = require('../services/refillReminderService');

async function loadRefillStats(userId, familyId, meds) {
  const access = selfReminderFilter(userId, familyId, 'di.');
  const [chronicRows] = await getPool().query(
    `SELECT cm.id as cm_id, cm.drug_inventory_id, cm.drug_code as cm_drug_code, cm.drug_name as cm_drug_name,
            cm.elder_id AS cm_elder_id, di.elder_id AS di_elder_id,
            di.*, d.spec_dosage, d.spec_dosage_unit, d.unit_capacity, d.unit_capacity_unit
     FROM chronic_medications cm
     LEFT JOIN drug_inventory di ON cm.drug_inventory_id = di.id
     LEFT JOIN drugs d ON di.drug_code COLLATE utf8mb4_unicode_ci = d.code
     WHERE cm.family_id = ? AND (${access.sql})`,
    [familyId, ...access.params]
  );
  const [invRows] = await getPool().query(
    `SELECT di.*, d.spec_dosage, d.spec_dosage_unit, d.unit_capacity, d.unit_capacity_unit, d.category, d.type1,
            e.name AS elder_name
     FROM drug_inventory di
     LEFT JOIN drugs d ON di.drug_code COLLATE utf8mb4_unicode_ci = d.code
     LEFT JOIN elders e ON di.elder_id = e.id
     WHERE (${access.sql})`,
    access.params
  );

  // 药箱按 drug_code / name 聚合（与 getDrugs 一致），供回退分支使用
  const groupMap = new Map();
  invRows.forEach(r => {
    const key = r.drug_code ? `CODE__${r.drug_code}` : `NAME__${r.name}`;
    if (!groupMap.has(key)) {
      groupMap.set(key, { _anchor: r, _quantity: 0, _byElder: new Map() });
    }
    const g = groupMap.get(key);
    const remain = r.remaining_quantity != null ? Number(r.remaining_quantity) : Number(r.quantity || 0);
    g._quantity += Math.max(0, remain);
    const eid = r.elder_id || '__none__';
    if (!g._byElder.has(eid)) g._byElder.set(eid, { elderId: r.elder_id || null, quantity: 0 });
    g._byElder.get(eid).quantity += Math.max(0, remain);
  });
  const allDrugs = [...groupMap.values()].map(g => ({
    drugCode: g._anchor.drug_code,
    name: g._anchor.name,
    specification: g._anchor.specification,
    manufacturer: g._anchor.manufacturer,
    unitCapacity: g._anchor.unit_capacity != null ? Number(g._anchor.unit_capacity) : null,
    unitCapacityUnit: g._anchor.unit_capacity_unit || '',
    quantity: g._quantity,
    byElder: [...g._byElder.values()],
  }));
  return buildRefillStats(chronicRows, meds, allDrugs);
}

module.exports = { loadRefillStats };
