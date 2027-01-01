// ========== 开药倒计时统一计算模型 ==========
// 核心不变量：只要用药计划存在，剩余天数就必须逐日 -1，建议开药日（今天 + 剩余天数）不得往后漂。
//
// 库存余量（drug_inventory.remaining_quantity）由后端 autoConsume 按用药计划逐日扣减，
// 但它可能没有真正扣减：药品库缺 unit_capacity、剂量单位与包装单位不一致、autoConsume 报错/返回
// success:false、或老数据没有 last_auto_calc_date。此时余量是静态快照，不能拿它当「实时库存」
// 去和逐日递减的时间口径竞争，否则就出现「天数不变、日期天天涨」。
//
// 统一口径：
//   supplyDays = 当前余量×每盒天数（库存口径，用户手动调低时反映真实余量）
//   timeDays   = 本计划从起始日起的应剩天数（每天严格 -1）
//   daysLeft   = min(supplyDays, timeDays)
// 即：余量比时间口径少（手动调低或消耗更快）信余量；余量因未扣减或补药而偏高时信时间口径。
// 补药应通过「新增/更新用药计划」重置起始日与数量，不能靠余量比大小猜。
// 注意：调用方传入的 totalDays 必须已经包含「已用天数」（timeDays = totalDays - daysUsed），否则时间口径会归零。
// 本模块导出供测试与页面共用；页面直接通过全局函数 calcRefillDaysFromStock / calcRefillDateFromModel 调用。

var REFILL_DAY_MS = 86400000;
var REFILL_DEFAULT_PACK_DAYS = 30;

function refillLocalMidnight(date) {
    var d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
}

function refillDaysBetween(a, b) {
    return Math.floor((refillLocalMidnight(a).getTime() - refillLocalMidnight(b).getTime()) / REFILL_DAY_MS);
}

// 用药计划的起始时间：startDate 优先，缺失或晚于今天时退回 createdAt，再兜底今天
function refillBaseDate(plan, today, parseLocal) {
    var start = parseLocal ? parseLocal(plan.startDate) : null;
    if (start && refillLocalMidnight(start).getTime() <= refillLocalMidnight(today).getTime()) return start;
    var created = parseLocal ? parseLocal(plan.createdAt) : null;
    if (created && refillLocalMidnight(created).getTime() <= refillLocalMidnight(today).getTime()) return created;
    if (start) return start;
    return today;
}

// 每盒能撑几天：剂量单位与包装单位一致且容量有效时按容量/每日总剂量算，否则退回「每盒约 30 天」
function refillPackDays(unitCapacity, perDayPills, unitCapacityUnit, doseUnit) {
    var cap = Number(unitCapacity);
    var perDay = Number(perDayPills);
    if (unitCapacityUnit && doseUnit && unitCapacityUnit !== doseUnit) return REFILL_DEFAULT_PACK_DAYS;
    if (cap > 0 && perDay > 0) return Math.max(1, Math.floor(cap / perDay));
    return REFILL_DEFAULT_PACK_DAYS;
}

// 统一剩余天数计算
function calcRefillDaysFromStock(qty, packDays, daysUsed, totalDays) {
    var q = Math.max(0, Number(qty) || 0);
    var p = Math.max(1, Number(packDays) || REFILL_DEFAULT_PACK_DAYS);
    var supplyDays = Math.floor(q * p + 1e-6);
    var timeDays = Math.max(0, Number(totalDays) - Number(daysUsed));
    return Math.min(supplyDays, timeDays);
}

// 建议开药日 = 今天 + 剩余天数（本地日期，不用 UTC 的 toISOString）
function calcRefillDateFromModel(today, daysLeft) {
    var d = refillLocalMidnight(today);
    d.setDate(d.getDate() + Math.max(1, Number(daysLeft) || 0));
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        REFILL_DAY_MS,
        REFILL_DEFAULT_PACK_DAYS,
        refillLocalMidnight,
        refillDaysBetween,
        refillBaseDate,
        refillPackDays,
        calcRefillDaysFromStock,
        calcRefillDateFromModel,
    };
}
