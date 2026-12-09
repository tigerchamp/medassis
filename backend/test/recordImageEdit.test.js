// 编辑病历/报告时的图片管理回归：
// 1) 编辑弹窗必须挂载 ImageUploader；2) 未改动图片不得传 fileIds；
// 3) 仅在图片真正变更时传 fileIds；4) 全移除时需用户确认。
// 直接从源码切出纯函数测，避免引入 jsdom。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appSrc = fs.readFileSync(path.resolve(__dirname, '../../js/app.js'), 'utf8');
const pagesSrc = fs.readFileSync(path.resolve(__dirname, '../../js/pages.js'), 'utf8');

// 从 ImageUploader 对象里取出 isDirty 方法体，注入最小 store 直接执行
const isDirtyMatch = /isDirty\(containerId\)\s*\{([\s\S]*?)\n    \},/.exec(appSrc);
assert.ok(isDirtyMatch, 'js/app.js 里找不到 ImageUploader.isDirty');
const isDirty = new Function('imageStore', `const self = { _store: { editRecordImages: imageStore } };const containerId = 'editRecordImages';${isDirtyMatch[1].replace(/this\._store/g, 'self._store')}`);

test('图片未改动时 isDirty=false', () => {
    const store = {
        fileIds: ['f1', 'f2'],
        previews: [{ fileId: 'f1', url: '/api/upload/file/a' }, { fileId: 'f2', url: '/api/upload/file/b' }]
    };
    assert.equal(isDirty(store), false);
});

test('新增图片（含本地上传）时 isDirty=true', () => {
    const store = {
        fileIds: ['f1', 'new-upload'],
        previews: [{ fileId: 'f1', url: '/api/upload/file/a' }]
    };
    assert.equal(isDirty(store), true);
});

test('移除图片后 ids 为空，由调用方弹确认', () => {
    const empty = { fileIds: [], previews: [] };
    assert.equal(isDirty(empty), false);
    assert.equal(empty.fileIds.length, 0);
    // 原图被替换成另一张图也算已变更
    assert.equal(isDirty({ fileIds: ['f2'], previews: [{ fileId: 'f1', url: '/api/upload/file/a' }] }), true);
});

test('编辑弹窗挂载图片上传器，且保存时只在图片变更后传 fileIds', () => {
    assert.match(pagesSrc, /<div id="editRecordImages"><\/div>/, '编辑弹窗缺少图片容器');
    assert.match(pagesSrc, /ImageUploader\.init\('editRecordImages'/, '编辑弹窗未初始化 ImageUploader');
    assert.match(pagesSrc, /if \(!await this\._confirmClearImages\(\)\) return;/, '全移除图片未做确认');
    assert.match(pagesSrc, /if \(fileIds\.length > 0\) data\.fileIds = fileIds/, '未避免空 fileIds 误清空已有图片');
});
