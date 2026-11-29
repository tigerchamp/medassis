// Issue #10 补充：药品说明书页的后台补全不应打扰用户。
// 1) 已存库的说明书不再重复调 fetch-info；
// 2) 获取中 / 获取成功 / 服务未配置 / 未找到都不弹 toast，只有真正失败才提示。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.resolve(__dirname, '../../js/pages.js'), 'utf8');

// 从 pages.js 中切出 PageDrugInfo 对象（到下一个 // ---------- 区块为止），
// 在隔离上下文里执行，避免依赖浏览器 DOM 和其他页面对象。
const start = source.indexOf('const PageDrugInfo = {');
const end = source.indexOf('// ---------- ', start + 10);
assert.ok(start >= 0 && end > start, '应能定位 PageDrugInfo 代码块');
const pageCode = source.slice(start, end);

function runAfterRender({ drug, fetchResult, fetchError }) {
  const toasts = [];
  const fetchCalls = [];
  const searchCalls = [];
  const bodyEl = { innerHTML: '加载中...' };
  const metaEl = { innerHTML: '' };
  const extraEl = { innerHTML: '' };
  const sandbox = {
    console: { warn() {} },
    document: {
      getElementById(id) {
        return { drugInfoBody: bodyEl, drugInfoHeaderMeta: metaEl, drugInfoExtra: extraEl }[id] || null;
      },
    },
    App: {
      state: { currentDrugCode: 'CODE-1', currentDrugName: '测试药', currentDrugSpec: '', currentDrugManufacturer: '' },
      toast: msg => toasts.push(msg),
    },
    Api: {
      drugLibrary: {
        get: async () => ({ drug }),
        search: async (...args) => { searchCalls.push(args); return { drugs: [] }; },
        fetchInfo: async params => {
          fetchCalls.push(params);
          if (fetchError) throw fetchError;
          return fetchResult;
        },
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(`${pageCode}\nthis.page = PageDrugInfo;`, sandbox);
  return sandbox.page.afterRender().then(() => ({
    toasts, fetchCalls, searchCalls, body: bodyEl.innerHTML,
  }));
}

test('已入库说明书：直接展示，不调用 fetch-info，也不弹任何提示', async () => {
  const drug = { code: 'CODE-1', name: '测试药', description: '【适应症】用于测试' };
  const r = await runAfterRender({ drug });
  assert.equal(r.fetchCalls.length, 0, '已有说明书不应重复获取');
  assert.deepEqual(r.toasts, [], '后台补全不应打扰用户');
  assert.match(r.body, /用于测试/);
});

test('无说明书但获取成功：静默补全展示，不弹「正在获取」「已更新」', async () => {
  const r = await runAfterRender({
    drug: { code: 'CODE-1', name: '测试药', description: '' },
    fetchResult: { drug: { code: 'CODE-1', name: '测试药', description: '【适应症】新获取' }, fetched: true },
  });
  assert.equal(r.fetchCalls.length, 1);
  assert.deepEqual(r.toasts, [], '获取中不提示、成功后也不提示');
  assert.match(r.body, /新获取/);
});

test('服务未配置 / 未找到：静默保留「暂无数据」，不弹 note', async () => {
  for (const note of ['药品说明书服务未配置（SHOWAPI_KEY）', '未找到该药品的说明书数据']) {
    const r = await runAfterRender({
      drug: { code: 'CODE-1', name: '测试药', description: '' },
      fetchResult: { drug: { code: 'CODE-1', name: '测试药', description: '' }, fetched: false, note },
    });
    assert.deepEqual(r.toasts, [], `note「${note}」不应展示给用户`);
    assert.match(r.body, /暂无/);
  }
});

test('获取失败：仍保留失败提示', async () => {
  const r = await runAfterRender({
    drug: { code: 'CODE-1', name: '测试药', description: '' },
    fetchError: new Error('网络异常'),
  });
  assert.equal(r.toasts.length, 1);
  assert.match(r.toasts[0], /获取说明书失败：网络异常/);
});
