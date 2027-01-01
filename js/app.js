// ========== 图片上传组件 ==========
// 用法：<div id="xxx"></div> 然后 ImageUploader.init('xxx', existingImages)
// 获取已上传的 fileIds：ImageUploader.getFileIds('xxx')
const ImageUploader = {
    _store: {}, // containerId -> { fileIds: [], previews: [] }

    // 给 url 加上 token 参数（供 img 标签鉴权）
    _authUrl(url) {
        const token = localStorage.getItem('fh_token');
        if (!token) return url;
        const sep = url.includes('?') ? '&' : '?';
        return url + sep + 'token=' + encodeURIComponent(token);
    },

    init(containerId, existingImages) {
        const container = document.getElementById(containerId);
        if (!container) return;
        const existing = (existingImages || []).map(img => ({
            fileId: img.fileId || img.id,
            url: img.url,
            originalName: img.originalName || ''
        }));
        this._store[containerId] = { fileIds: existing.map(e => e.fileId), previews: existing };
        this._render(containerId);
    },

    _render(containerId) {
        const container = document.getElementById(containerId);
        const store = this._store[containerId] || { fileIds: [], previews: [] };
        const urls = store.previews.map(x => this._authUrl(x.url));
        const urlsJson = JSON.stringify(urls).replace(/"/g, '&quot;');
        const previewHtml = store.previews.map((p, idx) => `
            <div class="img-upload-item" style="position:relative;width:72px;height:72px;border-radius:8px;overflow:hidden;flex-shrink:0;">
                <img src="${this._authUrl(p.url)}" style="width:100%;height:100%;object-fit:cover;cursor:pointer;" onclick="ImageViewer.show(${urlsJson},${idx});event.stopPropagation();">
                <button type="button" onclick="event.stopPropagation();ImageUploader.remove('${containerId}',${idx})" style="position:absolute;top:2px;right:2px;width:20px;height:20px;border-radius:50%;background:rgba(0,0,0,0.55);color:#fff;border:none;font-size:14px;line-height:20px;cursor:pointer;display:flex;align-items:center;justify-content:center;">×</button>
            </div>`).join('');
        const addBtn = store.previews.length >= 9 ? '' : `
            <label class="img-upload-add" style="width:72px;height:72px;border:2px dashed #cbd5e1;border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;color:#94a3b8;font-size:12px;">
                <i class="fas fa-camera" style="font-size:20px;margin-bottom:2px;"></i>添加
                <input type="file" accept="image/*" multiple style="display:none;" onchange="ImageUploader._onSelect('${containerId}',this)">
            </label>`;
        container.innerHTML = `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start;">${previewHtml}${addBtn}</div>`;
    },

    async _onSelect(containerId, inputEl) {
        const files = Array.from(inputEl.files);
        if (!files.length) return;
        inputEl.value = '';
        const store = this._store[containerId];
        if (!store) return;

        // 逐张上传，每上传完一张就追加预览，避免全量重渲染
        for (const file of files) {
            try {
                const res = await Api.upload([file]);
                for (const f of res.files) {
                    store.fileIds.push(f.id);
                    store.previews.push({ fileId: f.id, url: f.url, originalName: f.originalName });
                }
            } catch (err) {
                App.toast('图片上传失败: ' + err.message);
            }
        }
        this._render(containerId);
    },

    remove(containerId, idx) {
        const store = this._store[containerId];
        if (!store) return;
        store.fileIds.splice(idx, 1);
        store.previews.splice(idx, 1);
        this._render(containerId);
    },

    // 是否存在未保存到后端的图片变更（新增或移除）
    isDirty(containerId) {
        const store = this._store[containerId];
        if (!store) return false;
        const originalIds = (store.previews || []).filter(p => p.fileId && p.url).map(p => p.fileId);
        if (originalIds.length !== store.fileIds.length) return true;
        return originalIds.some((fid, i) => fid !== store.fileIds[i]);
    },

    getFileIds(containerId) {
        const store = this._store[containerId];
        return store ? store.fileIds : [];
    }
};

// ========== 图片查看器（点击放大，左右翻看） ==========
const ImageViewer = {
    _urls: [],
    _idx: 0,

    show(urls, idx = 0) {
        this._urls = urls;
        this._idx = idx;
        this._render();
    },

    _render() {
        let overlay = document.getElementById('imageViewerOverlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'imageViewerOverlay';
            document.body.appendChild(overlay);
        }
        const hasPrev = this._idx > 0;
        const hasNext = this._idx < this._urls.length - 1;
        overlay.innerHTML = `
            <div style="position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.92);display:flex;align-items:center;justify-content:center;" onclick="ImageViewer._onBgClick(event)">
                <button type="button" onclick="event.stopPropagation();ImageViewer.prev()" style="position:absolute;left:12px;top:50%;transform:translateY(-50%);width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,0.15);color:#fff;border:none;font-size:22px;cursor:pointer;${hasPrev?'':'opacity:0.3;pointer-events:none;'}"><i class="fas fa-chevron-left"></i></button>
                <img src="${this._urls[this._idx]}" style="max-width:92vw;max-height:88vh;object-fit:contain;border-radius:6px;" onclick="event.stopPropagation()">
                <button type="button" onclick="event.stopPropagation();ImageViewer.next()" style="position:absolute;right:12px;top:50%;transform:translateY(-50%);width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,0.15);color:#fff;border:none;font-size:22px;cursor:pointer;${hasNext?'':'opacity:0.3;pointer-events:none;'}"><i class="fas fa-chevron-right"></i></button>
                <button type="button" onclick="event.stopPropagation();ImageViewer.close()" style="position:absolute;top:16px;right:16px;width:40px;height:40px;border-radius:50%;background:rgba(255,255,255,0.15);color:#fff;border:none;font-size:20px;cursor:pointer;"><i class="fas fa-times"></i></button>
                <div style="position:absolute;bottom:16px;left:50%;transform:translateX(-50%);color:rgba(255,255,255,0.7);font-size:14px;">${this._idx + 1} / ${this._urls.length}</div>
            </div>`;
    },

    prev() { if (this._idx > 0) { this._idx--; this._render(); } },
    next() { if (this._idx < this._urls.length - 1) { this._idx++; this._render(); } },
    close() { const el = document.getElementById('imageViewerOverlay'); if (el) el.innerHTML = ''; },
    _onBgClick(e) { if (e.target === e.currentTarget) this.close(); }
};

// 键盘事件支持
document.addEventListener('keydown', e => {
    if (!document.getElementById('imageViewerOverlay')?.innerHTML) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); ImageViewer.prev(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); ImageViewer.next(); }
    else if (e.key === 'Escape') { ImageViewer.close(); }
});

// ========== 服药时间段选择组件 ==========
// 根据频次渲染早中晚时间段勾选框
const MedTimesUI = {
  slots: [
    { key: 'morning', label: '早上', time: '08:00', icon: '🌅' },
    { key: 'noon',    label: '中午', time: '12:00', icon: '☀️' },
    { key: 'evening', label: '晚上', time: '18:00', icon: '🌇' },
    { key: 'night',   label: '睡前', time: '21:00', icon: '🌙' },
  ],
  _state: {},  // prefix -> Set of selected keys

  // 默认选中的时间段：一天两次是「早 + 晚」，不是「早 + 中」
  // （直接取 slots 前 N 个会把 2 次默认成 早/中，与实际服药习惯不符）
  defaultKeys(freq) {
    const n = Math.min(Math.max(parseInt(freq) || 1, 1), this.slots.length);
    const presets = [
      ['morning'],
      ['morning', 'evening'],
      ['morning', 'noon', 'evening'],
      ['morning', 'noon', 'evening', 'night'],
    ];
    return presets[n - 1].slice();
  },

  render(prefix) {
    const freqInput = document.getElementById(prefix + 'Freq');
    const container = document.getElementById(prefix + 'TimeSlots');
    if (!freqInput || !container) return;

    const freq = Math.min(Math.max(parseInt(freqInput.value) || 1, 1), 4);
    if (!this._state[prefix]) {
      // 默认选中
      this._state[prefix] = new Set(this.defaultKeys(freq));
    }

    // 如果频次变小，移除多余的选中项
    const selected = this._state[prefix];
    const availableKeys = this.slots.slice(0, 4).map(s => s.key);
    for (const k of selected) {
      if (!availableKeys.includes(k)) selected.delete(k);
    }
    // 如果选中数超过频次，只保留前 freq 个
    if (selected.size > freq) {
      const keep = [...selected].slice(0, freq);
      selected.clear();
      keep.forEach(k => selected.add(k));
    }

    const html = this.slots.map(slot => {
      const checked = selected.has(slot.key) ? 'checked' : '';
      const disabled = '';
      return `<label style="display:inline-flex;align-items:center;gap:6px;margin:4px 12px 4px 0;padding:6px 12px;border-radius:8px;background:${checked ? '#e8f5e9' : '#f5f5f5'};cursor:pointer;font-size:14px;transition:background 0.2s;border:2px solid ${checked ? '#4caf50' : '#ddd'};">
        <input type="checkbox" ${checked} onchange="MedTimesUI._toggle('${prefix}','${slot.key}',this)" style="width:18px;height:18px;accent-color:#4caf50;cursor:pointer;">
        <span>${slot.icon}</span>
        <span>${slot.label}</span>
        <input type="time" value="${slot.time}" id="${prefix}Time_${slot.key}" style="width:80px;padding:2px 4px;border:1px solid #ddd;border-radius:4px;font-size:12px" onclick="event.stopPropagation()">
      </label>`;
    }).join('');

    container.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:4px;">${html}</div>
      <div style="font-size:12px;color:#999;margin-top:4px;">勾选 ${freq} 个时间段</div>`;
  },

  _toggle(prefix, key, checkbox) {
    const selected = this._state[prefix] || new Set();
    if (checkbox.checked) {
      // 勾选时允许增加次数（上限为 4 个固定时间段）
      if (selected.size >= 4) {
        checkbox.checked = false;
        App.toast('最多选择 4 个时间段');
        return;
      }
      selected.add(key);
    } else {
      // 取消勾选时至少保留 1 个时间段
      if (selected.size <= 1) {
        checkbox.checked = true;
        App.toast('至少选择 1 个时间段');
        return;
      }
      selected.delete(key);
    }
    this._state[prefix] = selected;
    // 勾选/取消后自动同步每日次数，实现双向联动
    const freqInput = document.getElementById(prefix + 'Freq');
    if (freqInput) freqInput.value = selected.size;
    this.render(prefix); // 重新渲染以更新样式与提示文案
  },

  // 获取选中的时间段列表
  getTimes(prefix) {
    const selected = this._state[prefix] || new Set();
    const times = [];
    for (const slot of this.slots) {
      if (selected.has(slot.key)) {
        const timeInput = document.getElementById(`${prefix}Time_${slot.key}`);
        times.push(timeInput ? timeInput.value : slot.time);
      }
    }
    return times.length > 0 ? times : ['08:00'];
  }
};

// ========== 表单草稿（防刷新丢数据） ==========
// 移动端下拉刷新 / 误触返回都会整页重载，正在填写的表单会全部清空。
// 这里把表单字段按「字段 id 指纹」存进 sessionStorage，重新进入页面时回填。
// 只在当前字段为空时回填：服务端或 OCR 预填的值优先，草稿不会覆盖真实数据。
const FormDraft = {
    PREFIX: 'fh_draft_',
    TTL: 12 * 60 * 60 * 1000,
    _timer: null,

    // 只收有 id 的可见可编辑字段（隐藏字段/锁定字段由程序控制，不进草稿）
    _fields(container) {
        if (!container) return [];
        return Array.from(container.querySelectorAll('input[id],select[id],textarea[id]'))
            .filter(el => (el.type !== 'hidden' || el.dataset.adoptedSelect) && !el.disabled && !el.readOnly);
    },

    // 用容器内字段 id 集合做指纹：不同表单天然得到不同 key，不需要各处手写 key
    _key(container) {
        const ids = this._fields(container).map(el => el.id).sort();
        if (!ids.length) return null;
        const sig = ids.join(',');
        let h = 0;
        for (let i = 0; i < sig.length; i++) h = ((h << 5) - h + sig.charCodeAt(i)) | 0;
        return this.PREFIX + (h >>> 0).toString(36);
    },

    // 找到字段所属的表单容器：弹框优先，否则是主内容区
    _containerOf(el) {
        if (!el || !el.closest) return null;
        return el.closest('.modal-content') || el.closest('#mainContent');
    },

    save(container) {
        const key = this._key(container);
        if (!key) return;
        const data = {};
        this._fields(container).forEach(el => { if (el.value) data[el.id] = el.value; });
        if (!Object.keys(data).length) return;
        try { sessionStorage.setItem(key, JSON.stringify({ ts: Date.now(), data })); } catch (e) { /* 配额满等，忽略 */ }
    },

    // 输入停顿 800ms 后落盘，避免逐字符写 sessionStorage
    scheduleSave(el) {
        const container = this._containerOf(el);
        if (!container) return;
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this.save(container), 800);
    },

    restore(container) {
        if (!container) return;
        const key = this._key(container);
        if (!key) return;
        let raw;
        try { raw = sessionStorage.getItem(key); } catch (e) { return; }
        if (!raw) return;
        let saved;
        try { saved = JSON.parse(raw); } catch (e) { return; }
        if (!saved || !saved.data || Date.now() - saved.ts > this.TTL) { this.clear(container); return; }
        this._fields(container).forEach(el => {
            const v = saved.data[el.id];
            if (v != null && v !== '' && !String(el.value || '').trim()) el.value = v;
        });
    },

    clear(container) {
        const key = this._key(container);
        if (key) { try { sessionStorage.removeItem(key); } catch (e) { /* 忽略 */ } }
    },

    // 保存成功后调用：从触发保存的元素往上找所在容器并清掉草稿
    clearHere(el) { this.clear(this._containerOf(el)); }
};

// ========== 药品库下拉建议组件 ==========
// 用法：在药品名称输入框上 oninput="DrugSuggest.onInput(this, '隐藏code字段id')"
// 选中后自动填充名称到当前输入框、code 到隐藏字段；未选中直接提交则后端按名匹配/入库
const DrugSuggest = {
    _timer: null,
    _currentInput: null,
    _autoFillMap: null,
    _lockedIds: [], // 已废弃：改用 inputEl._dsLockedIds 每个输入框独立管理

    onInput(inputEl, hiddenCodeId, autoFillMap, onCategoryChange) {
        this._currentInput = inputEl;
        if (inputEl) inputEl._dsCategoryCb = onCategoryChange || null;
        this._autoFillMap = autoFillMap || null;
        this._setHint(inputEl, '');
        this._markMatched(inputEl, false);
        this._bindBlur(inputEl);
        // 在输入元素上记住上下文，供 ensure 流程使用
        if (inputEl) {
            inputEl._dsHiddenId = hiddenCodeId || null;
            inputEl._dsAutoFillMap = autoFillMap || null;
        }
        // 用户改了名称视为未选中，解锁该输入框关联的字段
        if (hiddenCodeId) {
            const h = document.getElementById(hiddenCodeId);
            if (h) h.value = '';
        }
        this._unlockFields(inputEl);
        const am = (inputEl && inputEl._dsAutoFillMap) || this._autoFillMap;
        if (am) {
            Object.values(am).forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
        }
        clearTimeout(this._timer);
        const q = inputEl.value.trim();
        this._hide();
        if (!q) return;
        this._timer = setTimeout(() => {
            this._search(inputEl, q);
            if (inputEl && inputEl._dsCategoryCb) inputEl._dsCategoryCb();
        }, 220);
    },

    // 点击药品名称输入框时，若已有内容则直接显示匹配下拉（不清除已选 code、不解锁字段）
    showSuggestions(inputEl) {
        if (!inputEl) return;
        if (inputEl.readOnly) return; // 关联病历锁定后不允许弹出下拉
        this._currentInput = inputEl;
        this._autoFillMap = (inputEl._dsAutoFillMap) || null;
        const q = inputEl.value.trim();
        if (!q) return;
        this._search(inputEl, q);
    },

    async _search(inputEl, q) {
        try {
            // 带上已填写的规格/单位容量/厂商一起查询，后端按综合评分排序
            const res = await Api.drugLibrary.search(this._collectMatchParams(inputEl, q));
            this._render(inputEl, res.drugs || []);
        } catch (e) { /* 静默失败 */ }
    },

    _render(inputEl, drugs) {
        let box = inputEl.parentNode.querySelector('.drug-suggest');
        if (!box) {
            box = document.createElement('div');
            box.className = 'drug-suggest';
            inputEl.parentNode.style.position = 'relative';
            inputEl.parentNode.appendChild(box);
            box.onmousedown = (e) => e.preventDefault(); // 点击下拉不让输入框失焦，避免 blur 先于 click 隐藏下拉
        }
        const q = inputEl.value.trim();
        this._lastDrugs = drugs;
        const listHtml = drugs.map((d, i) => {
            const sub = this._specSummary(d);
            const name = this._esc(d.name);
            return `<div class="drug-suggest-item" onclick="DrugSuggest._pick(${i})">
                <div class="ds-name">${name}${d.pinyinAbbr ? `<span class="ds-py">${this._esc(d.pinyinAbbr)}</span>` : ''}</div>
                ${sub ? `<div class="ds-sub">${this._esc(sub)}</div>` : ''}
            </div>`;
        }).join('');
        // 药品允许重名（同名不同规格/厂商），所以始终显示"+添加新药品"按钮
        const addBtn = q ? `<div class="drug-suggest-item drug-suggest-add" onclick="DrugSuggest._addNewFromInput()"><i class="fas fa-plus"></i> 添加新药品"${this._esc(q)}"</div>` : '';
        box.innerHTML = (listHtml || '<div class="drug-suggest-item drug-suggest-empty">未找到匹配药品</div>') + addBtn;
        box.style.display = 'block';
        // 高亮精确匹配项并滚动到可见位置
        if (q) {
            const exactIdx = drugs.findIndex(d => d.name === q);
            if (exactIdx >= 0) {
                const target = box.querySelectorAll('.drug-suggest-item')[exactIdx];
                if (target) { target.classList.add('suggest-item-active'); target.scrollIntoView({ block: 'nearest' }); }
            }
        }
    },

    // 选中下拉项：填充名称、code，并按 autoFillMap 自动填充规格/单位容量/厂商并置灰
    _pick(index) {
        const drug = (this._lastDrugs || [])[index];
        if (!drug) return;
        const inputEl = this._currentInput;
        if (inputEl) inputEl.value = drug.name;
        this._setHiddenCode(inputEl, drug.code);
        this._applyAutoFill(inputEl, drug);
        if (drug.category && inputEl && inputEl._dsCategoryCb) {
            const catEl = document.getElementById('drugCategory');
            if (catEl && !catEl._userPicked) catEl.value = drug.category;
        }
        this._markMatched(inputEl, true);
        this._setHint(inputEl, '');
        this._hide();
        // 选中药品后通知处方多药品区块更新标题（程序设值不触发oninput）
        if (inputEl && inputEl.id && typeof PageAddRecord !== 'undefined' && PageAddRecord._updateHeader) {
            const m = inputEl.id.match(/^recordMed(\d+)Name$/);
            if (m) PageAddRecord._updateHeader(Number(m[1]));
        }
    },

    // OCR/粘贴填充时调用：把识别出的名称+规格+单位容量+厂商一起拿去匹配，
    // 精确则自动选中并补全规格等（不覆盖已识别出的值），不精确则显示红色提示和相似选项
    async matchAndFill(inputEl, name, autoFillMap) {
        if (!inputEl || !name || !name.trim()) return;
        inputEl.value = name.trim();
        this._currentInput = inputEl;
        this._bindBlur(inputEl);
        if (autoFillMap) {
            inputEl._dsAutoFillMap = autoFillMap;
            this._autoFillMap = autoFillMap;
        }
        try {
            const res = await Api.drugLibrary.match(this._collectMatchParams(inputEl, name.trim(), autoFillMap));
            if (res.exact) {
                inputEl.value = res.drug.name;
                this._setHiddenCode(inputEl, res.drug.code);
                this._applyAutoFill(inputEl, res.drug, false);
                this._markMatched(inputEl, true);
                this._setHint(inputEl, '');
                // 通知处方多药品区块更新标题
                if (inputEl.id && typeof PageAddRecord !== 'undefined' && PageAddRecord._updateHeader) {
                    const m = inputEl.id.match(/^recordMed(\d+)Name$/);
                    if (m) PageAddRecord._updateHeader(Number(m[1]));
                }
            } else {
                this._markMatched(inputEl, false);
                this._setHint(inputEl, '（无匹配，请选择或创建）');
                if (res.similar && res.similar.length > 0) {
                    this._render(inputEl, res.similar);
                }
            }
        } catch (e) { /* 静默失败 */ }
    },

    // 在label后显示/隐藏红色提示文字
    _setHint(inputEl, text) {
        if (!inputEl) return;
        const group = inputEl.closest('.form-group');
        if (!group) return;
        const label = group.querySelector('label');
        if (!label) return;
        let hint = label.querySelector('.match-hint');
        if (!hint) {
            hint = document.createElement('span');
            hint.className = 'match-hint';
            hint.style.cssText = 'color:red;font-size:12px;margin-left:4px;';
            label.appendChild(hint);
        }
        hint.textContent = text;
        hint.style.display = text ? 'inline' : 'none';
    },

    // 标记输入框是否已关联到库条目（关联→灰色背景；手动输入/未关联→白色背景）
    _markMatched(inputEl, matched) {
        if (!inputEl) return;
        inputEl._matched = !!matched;
        inputEl.style.backgroundColor = inputEl._matched ? '#f1f5f9' : '#ffffff';
    },

    // 绑定失焦检查（去重，仅绑定一次）
    _bindBlur(inputEl) {
        if (!inputEl || inputEl._drugBlurBound) return;
        inputEl._drugBlurBound = true;
        inputEl.addEventListener('blur', () => this._onBlur(inputEl));
    },

    // 失焦后检查：未关联则查询库，不精确匹配时显示红色提示（输入时不即时显示）
    async _onBlur(inputEl) {
        this._hide();
        const q = (inputEl?.value || '').trim();
        if (!q) { this._setHint(inputEl, ''); return; }
        // 延迟检查，避免点击下拉项时 blur 先于 pick 触发误判
        setTimeout(async () => {
            if (inputEl._matched) { this._setHint(inputEl, ''); return; }
            if ((inputEl.value || '').trim() !== q) return;
            try {
                // 带上已填写的规格/厂家一起校验，同名不同规格时不会误判为已存在
                const r = await Api.drugLibrary.check(this._collectMatchParams(inputEl, q));
                if ((inputEl.value || '').trim() !== q) return;
                this._setHint(inputEl, r.exists ? '' : '（无匹配，请选择或创建）');
            } catch (e) { /* 静默 */ }
        }, 200);
    },

    // 将药品的规格/单位容量/厂商等字段填充到 autoFillMap 指定的表单字段并置灰
    // overwrite=false（OCR 自动匹配场景）：仅当目标字段为空或值相同时才填充，避免覆盖识别出的规格/厂家
    _applyAutoFill(inputEl, drug, overwrite = true) {
        const autoFillMap = (inputEl && inputEl._dsAutoFillMap) || this._autoFillMap;
        this._unlockFields(inputEl);
        const lockIds = [];
        if (autoFillMap) {
            const fieldMap = {
                specDosage: drug.specDosage,
                specDosageUnit: drug.specDosageUnit,
                unitCapacity: drug.unitCapacity,
                unitCapacityUnit: drug.unitCapacityUnit,
                manufacturer: drug.manufacturer,
                specification: drug.specification
            };
            Object.entries(autoFillMap).forEach(([drugKey, elId]) => {
                const el = document.getElementById(elId);
                const val = fieldMap[drugKey];
                if (!el || val == null || val === '') return;
                const cur = String(el.value == null ? '' : el.value).trim();
                // 不覆盖模式：已填写且值不同则保留原值，且不加锁
                if (!overwrite && cur !== '' && cur !== String(val).trim()) return;
                el.value = val;
                el.disabled = true;
                el.style.backgroundColor = '#f1f5f9';
                el.style.color = '#64748b';
                lockIds.push(elId);
            });
        }
        if (inputEl) inputEl._dsLockedIds = lockIds;
    },

    // 收集当前表单已填写的规格/单位容量/厂商，与药品名一起提交给后端做综合匹配
    _collectMatchParams(inputEl, name, autoFillMap) {
        const am = autoFillMap || (inputEl && inputEl._dsAutoFillMap) || this._autoFillMap;
        const val = (id) => {
            if (!id) return '';
            const el = document.getElementById(id);
            return el ? String(el.value == null ? '' : el.value).trim() : '';
        };
        return {
            name: String(name != null ? name : (inputEl ? inputEl.value : '')).trim(),
            specDosage: am ? val(am.specDosage) : '',
            specDosageUnit: am ? val(am.specDosageUnit) : '',
            unitCapacity: am ? val(am.unitCapacity) : '',
            unitCapacityUnit: am ? val(am.unitCapacityUnit) : '',
            manufacturer: am ? val(am.manufacturer) : '',
            specification: am ? val(am.specification) : ''
        };
    },

    _setHiddenCode(inputEl, code) {
        const hiddenId = (inputEl && inputEl._dsHiddenId) || null;
        if (hiddenId) {
            const h = document.getElementById(hiddenId);
            if (h) h.value = code || '';
            return;
        }
        const hiddenEl = inputEl ? inputEl.parentNode.querySelector('input[type=hidden]') : null;
        if (hiddenEl) hiddenEl.value = code || '';
    },

    // 药品规格摘要，用于候选列表展示：优先规格文本，其次"每片X单位 · 每盒N单位"
    _specSummary(d) {
        if (!d) return '';
        const parts = [];
        const spec = String(d.specification || '').trim();
        if (spec) parts.push(spec);
        else if (d.specDosage != null && d.specDosage !== '') parts.push(`每片${d.specDosage}${d.specDosageUnit || ''}`);
        if (d.unitCapacity != null && d.unitCapacity !== '') parts.push(`每盒${d.unitCapacity}${d.unitCapacityUnit || ''}`);
        if (d.manufacturer) parts.push(d.manufacturer);
        return parts.join(' · ');
    },

    // 独立 overlay 显示"未找到药品/添加新药品"对话框，避免覆盖/关闭 OCR 表单 modal
    _showOverlay(html) {
        let overlay = document.getElementById('drugSuggestOverlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'drugSuggestOverlay';
            overlay.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.5);display:none;align-items:center;justify-content:center;padding:16px;';
            document.body.appendChild(overlay);
        }
        overlay.innerHTML = `<div style="background:#fff;border-radius:12px;padding:20px;max-width:480px;width:100%;max-height:88vh;overflow:auto;">${html}</div>`;
        overlay.style.display = 'flex';
    },

    _hideOverlay() {
        const overlay = document.getElementById('drugSuggestOverlay');
        if (overlay) overlay.style.display = 'none';
    },

    // 从输入框当前值直接添加新药品 → 弹出对话框录入完整信息
    _addNewFromInput() {
        const name = (this._currentInput?.value || '').trim();
        if (!name) { App.toast('请先输入药品名称'); return; }
        this._ensureInput = null; // 标记为下拉添加流程，而非 ensure 流程
        this._openAddDialog(name, null, null);
    },

    // 弹出添加药品对话框（按数据表字段录入）
    // onSuccess(drug)、onCancel() 由 ensure 流程传入；prefill 用于回填已识别/已填写的规格与厂商
    _openAddDialog(prefillName, onSuccess, onCancel, prefill) {
        this._addOnSuccess = onSuccess || null;
        this._addOnCancel = onCancel || null;
        const pf = prefill || {};
        const val = (v) => (v != null && v !== '' ? this._esc(v) : '');
        const selOpt = (arr, cur, def) => arr.map(u => `<option value="${u}"${u === (cur || def) ? ' selected' : ''}>${u}</option>`).join('');
        const specUnitOpts = ['g', 'mg', 'ml', 'μg'];
        const capUnitOpts = ['片', '粒', '袋', '支', '瓶', '贴'];
        this._showOverlay(`
            <h3 style="margin:0 0 16px;">添加新药品</h3>
            <p style="color:#64748b;font-size:13px;margin:0 0 12px;">该药品仅你及你的家庭组可见，请填写完整信息：</p>
            <div class="form-group"><label>药品名称 *</label><input id="drug-add-name" value="${this._esc(prefillName || '')}" placeholder="如：阿莫西林胶囊"></div>
            <div class="form-group"><label>规格（每片/袋含量）</label><div style="display:flex;gap:8px"><input id="drug-add-specdosage" type="number" step="0.001" value="${val(pf.specDosage)}" placeholder="如 0.25" style="flex:2"><select id="drug-add-specdosageunit" style="flex:1">${selOpt(specUnitOpts, pf.specDosageUnit, 'g')}</select></div></div>
            <div class="form-group"><label>单位容量（每盒/瓶数量）</label><div style="display:flex;gap:8px"><input id="drug-add-unitcap" type="number" value="${val(pf.unitCapacity)}" placeholder="如 20" style="flex:2"><select id="drug-add-unitcapunit" style="flex:1">${selOpt(capUnitOpts, pf.unitCapacityUnit, '片')}</select></div></div>
            <div class="form-group"><label>规格文本</label><input id="drug-add-spec" value="${val(pf.specification)}" placeholder="如：0.25g/片"></div>
            <div class="form-group"><label>生产厂商</label><input id="drug-add-manu" value="${val(pf.manufacturer)}" placeholder="如：扬子江药业"></div>
            <button class="btn-primary" style="width:100%;margin-bottom:8px;" onclick="DrugSuggest._submitAdd()"><i class="fas fa-check"></i> 确认添加</button>
            <button class="btn-outline" style="width:100%;color:#64748b;" onclick="DrugSuggest._cancelAdd()">取消</button>`);
        setTimeout(() => { const el = document.getElementById('drug-add-name'); if (el) { el.focus(); el.select(); } }, 50);
    },

    _submitAdd() {
        const name = (document.getElementById('drug-add-name')?.value || '').trim();
        if (!name) { App.toast('药品名称不能为空'); return; }
        const specDosageVal = document.getElementById('drug-add-specdosage')?.value;
        const unitCapVal = document.getElementById('drug-add-unitcap')?.value;
        const data = {
            name,
            specDosage: specDosageVal ? parseFloat(specDosageVal) : null,
            specDosageUnit: document.getElementById('drug-add-specdosageunit')?.value || null,
            unitCapacity: unitCapVal ? parseInt(unitCapVal, 10) : null,
            unitCapacityUnit: document.getElementById('drug-add-unitcapunit')?.value || null,
            specification: (document.getElementById('drug-add-spec')?.value || '').trim() || null,
            manufacturer: (document.getElementById('drug-add-manu')?.value || '').trim() || null,
        };
        console.log('[DrugSuggest._submitAdd] 提交添加药品，data=', JSON.stringify(data));
        console.log('[DrugSuggest._submitAdd] _ensureInput=', !!this._ensureInput, '_currentInput=', !!this._currentInput, '_addOnSuccess=', typeof this._addOnSuccess);
        Api.drugLibrary.add(data).then(r => {
            console.log('[DrugSuggest._submitAdd] API成功，response=', JSON.stringify(r));
            const drug = r.drug;
            // ensure 流程优先使用 _ensureInput，下拉添加流程使用 _currentInput
            const inputEl = this._ensureInput || this._currentInput;
            if (inputEl) inputEl.value = drug.name;
            this._setHiddenCode(inputEl, drug.code);
            this._applyAutoFill(inputEl, drug);
            this._markMatched(inputEl, true);
            this._setHint(inputEl, ''); // 清除"无匹配，请选择或创建"红字提示
            this._hideOverlay();
            this._hide();
            App.toast(`已添加药品：${drug.name}`);
            const cb = this._addOnSuccess; this._addOnSuccess = null; this._addOnCancel = null;
            console.log('[DrugSuggest._submitAdd] onSuccess回调=', typeof cb);
            if (cb) cb(drug);
        }).catch(e => {
            console.error('[DrugSuggest._submitAdd] API失败:', e);
            App.toast('添加失败：' + e.message);
        });
    },

    _cancelAdd() {
        this._hideOverlay();
        const cb = this._addOnCancel; this._addOnSuccess = null; this._addOnCancel = null;
        if (cb) cb();
    },

    // 保存前校验：不存在则提示相似项 + 添加按钮。返回 false 表示用户取消保存
    // 用法：if (false === await DrugSuggest.ensure(nameInputEl, true)) return;
    // returnAfterCreate=true：创建新药后 resolve(false) 中止保存，回表单让用户手动提交（用于 OCR modal 表单）
    ensure(inputEl, returnAfterCreate = false) {
        return new Promise(async (resolve) => {
            this._ensureReturnAfterCreate = returnAfterCreate;
            const name = (inputEl?.value || '').trim();
            console.log('[DrugSuggest.ensure] 开始, name=', name, 'returnAfterCreate=', returnAfterCreate);
            if (!name) { console.log('[DrugSuggest.ensure] 名称为空, resolve(true)'); resolve(true); return; }
            // 已从下拉选中（隐藏 code 有值）则跳过校验
            const hiddenId = inputEl && inputEl._dsHiddenId;
            if (hiddenId) {
                const h = document.getElementById(hiddenId);
                if (h && h.value) { console.log('[DrugSuggest.ensure] 已有hidden code=', h.value, ', resolve(true)'); resolve(true); return; }
            }
            try {
                // 名称 + 规格/单位容量/厂家 综合匹配：同名不同规格/厂家时 exists=false，
                // 弹出候选让用户选择，避免保存时静默创建重复药品
                const am = (inputEl && (inputEl._dsAutoFillMap || this._autoFillMap)) || null;
                const r = await Api.drugLibrary.check(this._collectMatchParams(inputEl, name, am));
                console.log('[DrugSuggest.ensure] check结果, exists=', r.exists, 'similarCount=', (r.similar || []).length);
                if (r.exists) {
                    // 已匹配：复用库中药，回填 code，补全（不覆盖）规格等并锁定字段
                    if (r.drug && r.drug.code) this._setHiddenCode(inputEl, r.drug.code);
                    if (r.drug) this._applyAutoFill(inputEl, r.drug, false);
                    this._markMatched(inputEl, true);
                    console.log('[DrugSuggest.ensure] 药品已存在, resolve(true)');
                    resolve(true); return;
                }
                this._ensureResolve = resolve;
                this._ensureInput = inputEl;
                this._lastSimilar = r.similar || [];
                console.log('[DrugSuggest.ensure] 药品未找到, 显示overlay等待用户选择');
                const simHtml = (r.similar || []).map((s, i) =>
                    `<div class="drug-suggest-item" onclick="DrugSuggest._pickSimilar(${i})">${this._esc(s.name)}${this._specSummary(s) ? `<span style="color:#94a3b8;font-size:12px;margin-left:6px;">${this._esc(this._specSummary(s))}</span>` : ''}</div>`
                ).join('') || '<div style="color:#94a3b8;padding:12px;text-align:center;">无相似药品</div>';
                this._showOverlay(`
                    <h3 style="margin:0 0 8px;">药品"${this._esc(name)}"未找到</h3>
                    <p style="color:#64748b;font-size:13px;margin:0 0 12px;">请选择已有药品，或创建新药品后保存：</p>
                    <div style="max-height:240px;overflow:auto;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:12px;">${simHtml}</div>
                    <button class="btn-primary" style="width:100%;margin-bottom:8px;" onclick="DrugSuggest._confirmAdd()"><i class="fas fa-plus"></i> 创建新药品并保存</button>
                    <button class="btn-outline" style="width:100%;color:#64748b;" onclick="DrugSuggest._cancelEnsure()"><i class="fas fa-arrow-left"></i> 返回重新修改</button>`);
            } catch (e) { resolve(true); }
        });
    },

    _pickSimilar(i) {
        const s = (this._lastSimilar || [])[i];
        if (s && this._ensureInput) {
            this._ensureInput.value = s.name;
            this._setHiddenCode(this._ensureInput, s.code || '');
            // 用户明确选中了某个规格/厂家的条目，用它的值覆盖并锁定
            this._applyAutoFill(this._ensureInput, s, true);
        }
        if (s) this._markMatched(this._ensureInput, true);
        this._hideOverlay();
        const r = this._ensureResolve; this._ensureResolve = null; this._ensureInput = null;
        if (r) r(true);
    },

    _confirmAdd() {
        console.log('[DrugSuggest._confirmAdd] 触发创建新药品, _ensureInput=', !!this._ensureInput, 'returnAfterCreate=', this._ensureReturnAfterCreate);
        const name = (this._ensureInput?.value || '').trim();
        // 用表单已填写/识别出的规格与厂商预填，减少重复创建
        const prefill = this._collectMatchParams(this._ensureInput, name, null);
        this._openAddDialog(name, (drug) => {
            console.log('[DrugSuggest._confirmAdd] onSuccess回调触发, drug=', drug?.code, drug?.name);
            const r = this._ensureResolve; const ret = this._ensureReturnAfterCreate; this._ensureResolve = null; this._ensureInput = null; this._ensureReturnAfterCreate = false;
            // returnAfterCreate=true → resolve(false) 中止保存，回表让用户手动提交；否则 resolve(true) 继续保存
            console.log('[DrugSuggest._confirmAdd] resolve(', !ret, ') ensurePromise=', !!r);
            if (r) r(!ret);
        }, () => {
            // 对话框取消：保持在 ensure 等待状态，不 resolve
            console.log('[DrugSuggest._confirmAdd] onCancel回调触发, 保持在ensure等待');
        });
    },

    _cancelEnsure() {
        this._hideOverlay();
        const r = this._ensureResolve; this._ensureResolve = null; this._ensureInput = null;
        if (r) r(false);
    },

    _unlockFields(inputEl) {
        if (!inputEl || !inputEl._dsLockedIds) return;
        inputEl._dsLockedIds.forEach(id => {
            const el = document.getElementById(id);
            if (el) { el.disabled = false; el.style.backgroundColor = ''; el.style.color = ''; }
        });
        inputEl._dsLockedIds = [];
    },

    _hide() {
        document.querySelectorAll('.drug-suggest').forEach(b => b.style.display = 'none');
    },

    _esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
};

// 点击页面空白处关闭下拉
document.addEventListener('click', (e) => {
    // 点击当前输入框或下拉项时不收起；点击其他input/字段时收起
    if (!e.target.closest('.drug-suggest') && e.target !== DrugSuggest._currentInput) DrugSuggest._hide();
    if (!e.target.closest('.hosp-suggest') && e.target !== HospitalSuggest._currentInput) HospitalSuggest._hide();
    if (!e.target.closest('.dept-suggest') && e.target !== DeptSuggest._currentInput) DeptSuggest._hide();
    if (typeof RecordSuggest !== 'undefined'
        && !e.target.closest('.record-suggest')
        && e.target !== RecordSuggest._currentInput) RecordSuggest._hide();
});

// ========== 医院库下拉建议组件 ==========
// 用法：在医院名称输入框上 onclick="HospitalSuggest.showSuggestions(this)" oninput="HospitalSuggest.onInput(this)"
// 选中后自动填充名称到当前输入框；点击时仅显示建议不改变关联态，输入修改时才解除关联
const HospitalSuggest = {
    _timer: null,
    _currentInput: null,
    _lastHospitals: [],

    // 点击输入框时显示匹配下拉（不修改值、不解除已建立的关联，保持灰色背景）
    showSuggestions(inputEl) {
        if (!inputEl) return;
        if (inputEl.readOnly) return; // 关联病历锁定后不允许弹出下拉
        this._currentInput = inputEl;
        this._bindBlur(inputEl);
        const q = inputEl.value.trim();
        if (!q) return;
        this._search(inputEl, q);
    },

    onInput(inputEl) {
        this._currentInput = inputEl;
        this._setHint(inputEl, '');
        this._markMatched(inputEl, false);
        this._bindBlur(inputEl);
        clearTimeout(this._timer);
        const q = inputEl.value.trim();
        this._hide();
        if (!q) return;
        this._timer = setTimeout(() => this._search(inputEl, q), 220);
    },

    async _search(inputEl, q) {
        try {
            const res = await Api.hospitals.search(q);
            this._render(inputEl, res.hospitals || []);
        } catch (e) { /* 静默失败 */ }
    },

    _render(inputEl, hospitals) {
        let box = inputEl.parentNode.querySelector('.hosp-suggest');
        if (!box) {
            box = document.createElement('div');
            box.className = 'hosp-suggest';
            inputEl.parentNode.style.position = 'relative';
            inputEl.parentNode.appendChild(box);
            box.onmousedown = (e) => e.preventDefault(); // 点击下拉不让输入框失焦，避免 blur 先于 click 隐藏下拉
        }
        this._lastHospitals = hospitals;
        const q = inputEl.value.trim();
        const listHtml = hospitals.map((h, i) => {
            const name = this._esc(h.name);
            const sub = [h.abbreviation, h.alias].filter(x => x).map(x => this._esc(x)).join(' / ');
            return `<div class="hosp-suggest-item" onclick="HospitalSuggest._pick(${i})">${name}${sub ? `<span style="color:#94a3b8;font-size:12px;margin-left:6px;">${sub}</span>` : ''}</div>`;
        }).join('');
        // 当输入文字已与某医院名称完全精确匹配时，不再显示"+添加新医院"
        const hasExact = hospitals.some(h => h.name === q);
        const addBtn = (q && !hasExact) ? `<div class="hosp-suggest-item hosp-suggest-add" onclick="HospitalSuggest._addNewFromInput()"><i class="fas fa-plus"></i> 添加新医院"${this._esc(q)}"</div>` : '';
        box.innerHTML = (listHtml || '<div class="hosp-suggest-item hosp-suggest-empty">未找到匹配医院</div>') + addBtn;
        box.style.display = 'block';
        // 高亮精确匹配项并滚动到可见位置
        if (q) {
            const exactIdx = hospitals.findIndex(h => h.name === q);
            if (exactIdx >= 0) {
                const target = box.querySelectorAll('.hosp-suggest-item')[exactIdx];
                if (target) { target.classList.add('suggest-item-active'); target.scrollIntoView({ block: 'nearest' }); }
            }
        }
    },

    _pick(index) {
        const hosp = (this._lastHospitals || [])[index];
        if (!hosp || !this._currentInput) return;
        this._currentInput.value = hosp.name;
        this._currentInput._matchedHospitalId = hosp.id;
        this._markMatched(this._currentInput, true);
        this._setHint(this._currentInput, '');
        this._hide();
    },

    // OCR/粘贴填充时调用：与数据库匹配，精确则自动选中，不精确则显示红色提示和相似选项
    async matchAndFill(inputEl, name) {
        if (!inputEl || !name || !name.trim()) return;
        inputEl.value = name.trim();
        this._currentInput = inputEl;
        this._bindBlur(inputEl);
        try {
            const res = await Api.hospitals.match(name.trim());
            if (res.exact) {
                inputEl.value = res.hospital.name;
                inputEl._matchedHospitalId = res.hospital.id;
                this._markMatched(inputEl, true);
                this._setHint(inputEl, '');
            } else {
                inputEl._matchedHospitalId = null;
                this._markMatched(inputEl, false);
                this._setHint(inputEl, '（无匹配，请选择或创建）');
                if (res.similar && res.similar.length > 0) {
                    this._render(inputEl, res.similar);
                }
            }
        } catch (e) { /* 静默失败 */ }
    },

    // 在label后显示/隐藏红色提示文字
    _setHint(inputEl, text) {
        if (!inputEl) return;
        const group = inputEl.closest('.form-group');
        if (!group) return;
        const label = group.querySelector('label');
        if (!label) return;
        let hint = label.querySelector('.match-hint');
        if (!hint) {
            hint = document.createElement('span');
            hint.className = 'match-hint';
            hint.style.cssText = 'color:red;font-size:12px;margin-left:4px;';
            label.appendChild(hint);
        }
        hint.textContent = text;
        hint.style.display = text ? 'inline' : 'none';
    },

    // 标记输入框是否已关联到库条目（关联→灰色背景；手动输入/未关联→白色背景）
    _markMatched(inputEl, matched) {
        if (!inputEl) return;
        inputEl._matched = !!matched;
        inputEl.style.backgroundColor = inputEl._matched ? '#f1f5f9' : '#ffffff';
    },

    // 绑定失焦检查（去重，仅绑定一次）
    _bindBlur(inputEl) {
        if (!inputEl || inputEl._hspBlurBound) return;
        inputEl._hspBlurBound = true;
        inputEl.addEventListener('blur', () => this._onBlur(inputEl));
    },

    // 失焦后检查：未关联则查询库，不精确匹配时显示红色提示（输入时不即时显示）
    async _onBlur(inputEl) {
        this._hide();
        const q = (inputEl?.value || '').trim();
        if (!q) { this._setHint(inputEl, ''); return; }
        // 延迟检查，避免点击下拉项时 blur 先于 pick 触发误判
        setTimeout(async () => {
            if (inputEl._matched) { this._setHint(inputEl, ''); return; }
            if ((inputEl.value || '').trim() !== q) return;
            try {
                const r = await Api.hospitals.check(q);
                if ((inputEl.value || '').trim() !== q) return;
                this._setHint(inputEl, r.exists ? '' : '（无匹配，请选择或创建）');
            } catch (e) { /* 静默 */ }
        }, 200);
    },

    // 独立 overlay（同 DrugSuggest，避免覆盖/关闭 OCR 表单 modal）
    _showOverlay(html) {
        let overlay = document.getElementById('hospitalSuggestOverlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'hospitalSuggestOverlay';
            overlay.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.5);display:none;align-items:center;justify-content:center;padding:16px;';
            document.body.appendChild(overlay);
        }
        overlay.innerHTML = `<div style="background:#fff;border-radius:12px;padding:20px;max-width:480px;width:100%;max-height:88vh;overflow:auto;">${html}</div>`;
        overlay.style.display = 'flex';
    },
    _hideOverlay() {
        const overlay = document.getElementById('hospitalSuggestOverlay');
        if (overlay) overlay.style.display = 'none';
    },

    // 从输入框当前值直接添加新医院 → 弹出对话框录入完整信息
    _addNewFromInput() {
        const name = (this._currentInput?.value || '').trim();
        if (!name) { App.toast('请先输入医院名称'); return; }
        this._openAddDialog(name, null, null);
    },

    // 弹出添加医院对话框（按数据表字段录入）
    // onSuccess(hospital)、onCancel() 由 ensure 流程传入
    _openAddDialog(prefillName, onSuccess, onCancel) {
        this._addOnSuccess = onSuccess || null;
        this._addOnCancel = onCancel || null;
        this._showOverlay(`
            <h3 style="margin:0 0 16px;">添加新医院</h3>
            <p style="color:#64748b;font-size:13px;margin:0 0 12px;">该医院仅你及你的家庭组可见，请填写完整信息：</p>
            <div class="form-group"><label>医院名称 *</label><input id="hosp-add-name" value="${this._esc(prefillName || '')}" placeholder="如：市中心医院"></div>
            <div class="form-group"><label>简称</label><input id="hosp-add-abbr" placeholder="如：市医院"></div>
            <div class="form-group"><label>别名</label><input id="hosp-add-alias" placeholder="多个别名用逗号分隔"></div>
            <div class="form-group"><label>联系电话</label><input id="hosp-add-phone" placeholder="如：0571-12345678"></div>
            <div class="form-group"><label>地址</label><input id="hosp-add-address" placeholder="详细地址"></div>
            <button class="btn-primary" style="width:100%;margin-bottom:8px;" onclick="HospitalSuggest._submitAdd()"><i class="fas fa-check"></i> 确认添加</button>
            <button class="btn-outline" style="width:100%;color:#64748b;" onclick="HospitalSuggest._cancelAdd()">取消</button>`);
        setTimeout(() => { const el = document.getElementById('hosp-add-name'); if (el) { el.focus(); el.select(); } }, 50);
    },

    _submitAdd() {
        const name = (document.getElementById('hosp-add-name')?.value || '').trim();
        if (!name) { App.toast('医院名称不能为空'); return; }
        const data = {
            name,
            abbreviation: (document.getElementById('hosp-add-abbr')?.value || '').trim(),
            alias: (document.getElementById('hosp-add-alias')?.value || '').trim(),
            phone: (document.getElementById('hosp-add-phone')?.value || '').trim(),
            address: (document.getElementById('hosp-add-address')?.value || '').trim(),
        };
        Api.hospitals.add(data.name, data.abbreviation, data.alias, data.phone, data.address).then(r => {
            if (this._currentInput) this._currentInput.value = r.hospital.name;
            this._markMatched(this._currentInput, true);
            this._hideOverlay();
            this._hide();
            App.toast(`已添加医院：${r.hospital.name}（${r.hospital.pinyinAbbr || '-'}）`);
            const cb = this._addOnSuccess; this._addOnSuccess = null; this._addOnCancel = null;
            if (cb) cb(r.hospital);
        }).catch(e => App.toast('添加失败：' + e.message));
    },

    _cancelAdd() {
        this._hideOverlay();
        const cb = this._addOnCancel; this._addOnSuccess = null; this._addOnCancel = null;
        if (cb) cb();
    },

    // 保存前校验：不存在则提示相似项 + 添加按钮。返回 false 表示用户取消保存
    // returnAfterCreate=true：创建新医院后 resolve(false) 中止保存，回表单让用户手动提交（用于 OCR modal 表单）
    ensure(inputEl, returnAfterCreate = false) {
        return new Promise(async (resolve) => {
            this._ensureReturnAfterCreate = returnAfterCreate;
            const name = (inputEl?.value || '').trim();
            if (!name) { resolve(true); return; }
            try {
                const r = await Api.hospitals.check(name);
                if (r.exists) { resolve(true); return; }
                this._ensureResolve = resolve;
                this._ensureInput = inputEl;
                this._lastSimilar = r.similar || [];
                const simHtml = (r.similar || []).map((s, i) =>
                    `<div class="hosp-suggest-item" onclick="HospitalSuggest._pickSimilar(${i})">${this._esc(s.name)}${s.alias ? `<span style="color:#94a3b8;font-size:12px;margin-left:6px;">${this._esc(s.alias)}</span>` : ''}</div>`
                ).join('') || '<div style="color:#94a3b8;padding:12px;text-align:center;">无相似医院</div>';
                this._showOverlay(`
                    <h3 style="margin:0 0 8px;">医院"${this._esc(name)}"未找到</h3>
                    <p style="color:#64748b;font-size:13px;margin:0 0 12px;">请选择已有医院，或创建新医院后保存：</p>
                    <div style="max-height:240px;overflow:auto;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:12px;">${simHtml}</div>
                    <button class="btn-primary" style="width:100%;margin-bottom:8px;" onclick="HospitalSuggest._confirmAdd()"><i class="fas fa-plus"></i> 创建新医院并保存</button>
                    <button class="btn-outline" style="width:100%;color:#64748b;" onclick="HospitalSuggest._cancelEnsure()"><i class="fas fa-arrow-left"></i> 返回重新修改</button>`);
            } catch (e) { resolve(true); }
        });
    },
    _pickSimilar(i) {
        const s = (this._lastSimilar || [])[i];
        if (s && this._ensureInput) this._ensureInput.value = s.name;
        if (s) this._markMatched(this._ensureInput, true);
        this._hideOverlay();
        const r = this._ensureResolve; this._ensureResolve = null; this._ensureInput = null;
        if (r) r(true);
    },
    _confirmAdd() {
        const name = (this._ensureInput?.value || '').trim();
        this._currentInput = this._ensureInput || this._currentInput;
        const resolve = this._ensureResolve;
        const ret = this._ensureReturnAfterCreate;
        this._ensureResolve = null; this._ensureInput = null; this._ensureReturnAfterCreate = false;
        // 关闭"未找到"弹窗后弹出录入对话框；成功→(returnAfterCreate?resolve(false)回表单:resolve(true)继续保存)，取消→中止保存
        this._hideOverlay();
        this._openAddDialog(name,
            () => { if (resolve) resolve(!ret); },
            () => { if (resolve) resolve(false); }
        );
    },
    _confirmKeep() {
        this._hideOverlay();
        const r = this._ensureResolve; this._ensureResolve = null; this._ensureInput = null;
        if (r) r(true);
    },
    _cancelEnsure() {
        this._hideOverlay();
        const r = this._ensureResolve; this._ensureResolve = null; this._ensureInput = null;
        if (r) r(false);
    },

    _hide() {
        document.querySelectorAll('.hosp-suggest').forEach(b => b.style.display = 'none');
    },

    _esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
};

// ========== 科室下拉建议组件 ==========
// 用法：在科室输入框上 onclick="DeptSuggest.showSuggestions(this)" oninput="DeptSuggest.onInput(this)"
const DeptSuggest = {
    _timer: null,
    _currentInput: null,
    _lastDepts: [],

    // 独立 overlay（同 DrugSuggest/HospitalSuggest，避免覆盖/关闭 OCR 表单 modal）
    _showOverlay(html) {
        let overlay = document.getElementById('deptSuggestOverlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'deptSuggestOverlay';
            overlay.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.5);display:none;align-items:center;justify-content:center;padding:16px;';
            document.body.appendChild(overlay);
        }
        overlay.innerHTML = `<div style="background:#fff;border-radius:12px;padding:20px;max-width:480px;width:100%;max-height:88vh;overflow:auto;">${html}</div>`;
        overlay.style.display = 'flex';
    },
    _hideOverlay() {
        const overlay = document.getElementById('deptSuggestOverlay');
        if (overlay) overlay.style.display = 'none';
    },

    // 点击输入框时显示匹配下拉（不修改值、不解除已建立的关联，保持灰色背景）
    showSuggestions(inputEl) {
        if (!inputEl) return;
        if (inputEl.readOnly) return; // 关联病历锁定后不允许弹出下拉
        this._currentInput = inputEl;
        this._bindBlur(inputEl);
        const q = inputEl.value.trim();
        if (!q) return;
        this._search(inputEl, q);
    },

    onInput(inputEl) {
        this._currentInput = inputEl;
        this._setHint(inputEl, '');
        this._markMatched(inputEl, false);
        this._bindBlur(inputEl);
        clearTimeout(this._timer);
        const q = inputEl.value.trim();
        this._hide();
        if (!q) return;
        this._timer = setTimeout(() => this._search(inputEl, q), 180);
    },

    async _search(inputEl, q) {
        try {
            const res = await Api.departments.search(q);
            this._render(inputEl, res.departments || []);
        } catch (e) { /* 静默 */ }
    },

    _render(inputEl, depts) {
        let box = inputEl.parentNode.querySelector('.dept-suggest');
        if (!box) {
            box = document.createElement('div');
            box.className = 'dept-suggest';
            inputEl.parentNode.style.position = 'relative';
            inputEl.parentNode.appendChild(box);
            box.onmousedown = (e) => e.preventDefault(); // 点击下拉不让输入框失焦，避免 blur 先于 click 隐藏下拉
        }
        this._lastDepts = depts;
        const q = inputEl.value.trim();
        const listHtml = depts.map((d, i) => {
            const name = this._esc(d.name);
            const sub = [d.abbreviation, d.alias].filter(x => x).map(x => this._esc(x)).join(' / ');
            return `<div class="dept-suggest-item" onclick="DeptSuggest._pick(${i})">${name}${sub ? `<span style="color:#94a3b8;font-size:12px;margin-left:6px;">${sub}</span>` : ''}</div>`;
        }).join('');
        // 当输入文字已与某科室名称完全精确匹配时，不再显示"+添加新科室"
        const hasExact = depts.some(d => d.name === q);
        const addBtn = (q && !hasExact) ? `<div class="dept-suggest-item dept-suggest-add" onclick="DeptSuggest._addNewFromInput()"><i class="fas fa-plus"></i> 添加新科室"${this._esc(q)}"</div>` : '';
        box.innerHTML = (listHtml || '<div class="dept-suggest-item dept-suggest-empty">未找到匹配科室</div>') + addBtn;
        box.style.display = 'block';
        // 高亮精确匹配项并滚动到可见位置
        if (q) {
            const exactIdx = depts.findIndex(d => d.name === q);
            if (exactIdx >= 0) {
                const target = box.querySelectorAll('.dept-suggest-item')[exactIdx];
                if (target) { target.classList.add('suggest-item-active'); target.scrollIntoView({ block: 'nearest' }); }
            }
        }
    },

    _pick(index) {
        const dept = (this._lastDepts || [])[index];
        if (!dept || !this._currentInput) return;
        this._currentInput.value = dept.name;
        this._markMatched(this._currentInput, true);
        this._setHint(this._currentInput, '');
        this._hide();
    },

    // OCR/粘贴填充时调用：与数据库匹配，精确则自动选中，不精确则显示红色提示和相似选项
    // 科室后端无 match 端点，复用 check（exists 视为精确匹配）
    async matchAndFill(inputEl, name) {
        if (!inputEl || !name || !name.trim()) return;
        inputEl.value = name.trim();
        this._currentInput = inputEl;
        this._bindBlur(inputEl);
        try {
            const res = await Api.departments.check(name.trim());
            if (res.exists && res.department) {
                inputEl.value = res.department.name;
                this._markMatched(inputEl, true);
                this._setHint(inputEl, '');
            } else {
                this._markMatched(inputEl, false);
                this._setHint(inputEl, '（无匹配，请选择或创建）');
                if (res.similar && res.similar.length > 0) {
                    this._render(inputEl, res.similar);
                }
            }
        } catch (e) { /* 静默失败 */ }
    },

    // 在label后显示/隐藏红色提示文字
    _setHint(inputEl, text) {
        if (!inputEl) return;
        const group = inputEl.closest('.form-group');
        if (!group) return;
        const label = group.querySelector('label');
        if (!label) return;
        let hint = label.querySelector('.match-hint');
        if (!hint) {
            hint = document.createElement('span');
            hint.className = 'match-hint';
            hint.style.cssText = 'color:red;font-size:12px;margin-left:4px;';
            label.appendChild(hint);
        }
        hint.textContent = text;
        hint.style.display = text ? 'inline' : 'none';
    },

    // 标记输入框是否已关联到库条目（关联→灰色背景；手动输入/未关联→白色背景）
    _markMatched(inputEl, matched) {
        if (!inputEl) return;
        inputEl._matched = !!matched;
        inputEl.style.backgroundColor = inputEl._matched ? '#f1f5f9' : '#ffffff';
    },

    // 绑定失焦检查（去重，仅绑定一次）
    _bindBlur(inputEl) {
        if (!inputEl || inputEl._deptBlurBound) return;
        inputEl._deptBlurBound = true;
        inputEl.addEventListener('blur', () => this._onBlur(inputEl));
    },

    // 失焦后检查：未关联则查询库，不精确匹配时显示红色提示（输入时不即时显示）
    async _onBlur(inputEl) {
        this._hide();
        const q = (inputEl?.value || '').trim();
        if (!q) { this._setHint(inputEl, ''); return; }
        // 延迟检查，避免点击下拉项时 blur 先于 pick 触发误判
        setTimeout(async () => {
            if (inputEl._matched) { this._setHint(inputEl, ''); return; }
            if ((inputEl.value || '').trim() !== q) return;
            try {
                const r = await Api.departments.check(q);
                if ((inputEl.value || '').trim() !== q) return;
                this._setHint(inputEl, r.exists ? '' : '（无匹配，请选择或创建）');
            } catch (e) { /* 静默 */ }
        }, 200);
    },

    // 从输入框当前值直接添加新科室 → 弹出对话框录入完整信息
    _addNewFromInput() {
        const name = (this._currentInput?.value || '').trim();
        if (!name) { App.toast('请先输入科室名称'); return; }
        this._openAddDialog(name, null, null);
    },

    // 弹出添加科室对话框（按数据表字段录入）
    _openAddDialog(prefillName, onSuccess, onCancel) {
        this._addOnSuccess = onSuccess || null;
        this._addOnCancel = onCancel || null;
        const catOpts = ['', '内科', '外科', '妇产科', '儿科', '眼科', '耳鼻喉科', '口腔科', '皮肤科', '中医科', '急诊科', '医技科', '其他'];
        const catHtml = catOpts.map(c => `<option value="${c}"${c === '' ? ' selected' : ''}>${c || '请选择类别'}</option>`).join('');
        this._showOverlay(`
            <h3 style="margin:0 0 16px;">添加新科室</h3>
            <p style="color:#64748b;font-size:13px;margin:0 0 12px;">该科室仅你及你的家庭组可见，请填写完整信息：</p>
            <div class="form-group"><label>科室名称 *</label><input id="dept-add-name" value="${this._esc(prefillName || '')}" placeholder="如：心血管内科"></div>
            <div class="form-group"><label>简称</label><input id="dept-add-abbr" placeholder="如：心内科"></div>
            <div class="form-group"><label>别名</label><input id="dept-add-alias" placeholder="多个别名用逗号分隔"></div>
            <div class="form-group"><label>类别</label><select id="dept-add-category">${catHtml}</select></div>
            <button class="btn-primary" style="width:100%;margin-bottom:8px;" onclick="DeptSuggest._submitAdd()"><i class="fas fa-check"></i> 确认添加</button>
            <button class="btn-outline" style="width:100%;color:#64748b;" onclick="DeptSuggest._cancelAdd()">取消</button>`);
        setTimeout(() => { const el = document.getElementById('dept-add-name'); if (el) { el.focus(); el.select(); } }, 50);
    },

    _submitAdd() {
        const name = (document.getElementById('dept-add-name')?.value || '').trim();
        if (!name) { App.toast('科室名称不能为空'); return; }
        const data = {
            name,
            abbreviation: (document.getElementById('dept-add-abbr')?.value || '').trim(),
            alias: (document.getElementById('dept-add-alias')?.value || '').trim(),
            category: (document.getElementById('dept-add-category')?.value || '').trim(),
        };
        Api.departments.add(data.name, data.abbreviation, data.alias, data.category).then(r => {
            if (this._currentInput) this._currentInput.value = r.department.name;
            this._markMatched(this._currentInput, true);
            this._hideOverlay();
            this._hide();
            App.toast(`已添加科室：${r.department.name}（${r.department.pinyinAbbr || '-'}）`);
            const cb = this._addOnSuccess; this._addOnSuccess = null; this._addOnCancel = null;
            if (cb) cb(r.department);
        }).catch(e => App.toast('添加失败：' + e.message));
    },

    _cancelAdd() {
        this._hideOverlay();
        const cb = this._addOnCancel; this._addOnSuccess = null; this._addOnCancel = null;
        if (cb) cb();
    },

    // 保存前校验：不存在则提示相似项 + 添加按钮。返回 false 表示用户取消保存
    ensure(inputEl) {
        return new Promise(async (resolve) => {
            const name = (inputEl?.value || '').trim();
            if (!name) { resolve(true); return; }
            try {
                const r = await Api.departments.check(name);
                if (r.exists) { resolve(true); return; }
                this._ensureResolve = resolve;
                this._ensureInput = inputEl;
                this._lastSimilar = r.similar || [];
                const simHtml = (r.similar || []).map((s, i) =>
                    `<div class="dept-suggest-item" onclick="DeptSuggest._pickSimilar(${i})">${this._esc(s.name)}${s.alias ? `<span style="color:#94a3b8;font-size:12px;margin-left:6px;">${this._esc(s.alias)}</span>` : ''}</div>`
                ).join('') || '<div style="color:#94a3b8;padding:12px;text-align:center;">无相似科室</div>';
                this._showOverlay(`
                    <h3 style="margin:0 0 8px;">科室"${this._esc(name)}"未找到</h3>
                    <p style="color:#64748b;font-size:13px;margin:0 0 12px;">请选择已有科室，或创建新科室后保存：</p>
                    <div style="max-height:240px;overflow:auto;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:12px;">${simHtml}</div>
                    <button class="btn-primary" style="width:100%;margin-bottom:8px;" onclick="DeptSuggest._confirmAdd()"><i class="fas fa-plus"></i> 创建新科室并保存</button>
                    <button class="btn-outline" style="width:100%;color:#64748b;" onclick="DeptSuggest._cancelEnsure()"><i class="fas fa-arrow-left"></i> 返回重新修改</button>`);
            } catch (e) { resolve(true); }
        });
    },
    _pickSimilar(i) {
        const s = (this._lastSimilar || [])[i];
        if (s && this._ensureInput) this._ensureInput.value = s.name;
        if (s) this._markMatched(this._ensureInput, true);
        this._hideOverlay();
        const r = this._ensureResolve; this._ensureResolve = null; this._ensureInput = null;
        if (r) r(true);
    },
    _confirmAdd() {
        const name = (this._ensureInput?.value || '').trim();
        this._currentInput = this._ensureInput || this._currentInput;
        const resolve = this._ensureResolve;
        const ret = this._ensureReturnAfterCreate;
        this._ensureResolve = null; this._ensureInput = null; this._ensureReturnAfterCreate = false;
        this._hideOverlay();
        this._openAddDialog(name,
            () => { if (resolve) resolve(!ret); },
            () => { if (resolve) resolve(false); }
        );
    },
    _confirmKeep() {
        this._hideOverlay();
        const r = this._ensureResolve; this._ensureResolve = null; this._ensureInput = null;
        if (r) r(true);
    },
    _cancelEnsure() {
        this._hideOverlay();
        const r = this._ensureResolve; this._ensureResolve = null; this._ensureInput = null;
        if (r) r(false);
    },

    _hide() {
        document.querySelectorAll('.dept-suggest').forEach(b => b.style.display = 'none');
    },

    _esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
};

// ========== 病历选择器组件 ==========
// 用法：<input id="recordRelatedText" type="text" readonly placeholder="点击选择关联病历"
//        data-elder-id="成员ID"
//        onclick="RecordSuggest.showSuggestions(this,'recordRelated',PageAddRecord.onRelatedChange.bind(PageAddRecord))">
//      <input type="hidden" id="recordRelated">
// 选中后把病历ID写入隐藏字段，并调用 onPick(recordId)。
const RecordSuggest = {
    _records: [],
    _filtered: [],
    _currentInput: null,
    _currentHiddenId: null,
    _currentOnPick: null,

    _PLACEHOLDER: '无匹配，同步创建',

    // 输入框内预填的“无匹配，同步创建”或空串都不是搜索词，必须视为空。
    // 否则会被当作关键词去过滤，任何病历都匹配不上，下拉看起来就是空的。
    _query(inputEl) {
        const raw = ((inputEl && inputEl.value) || '').trim();
        return (raw === '' || raw === this._PLACEHOLDER) ? '' : raw;
    },

    // 点击输入框打开下拉：始终展示全部病历，不受输入框占位文本影响
    showSuggestions(inputEl, hiddenId, onPick) {
        if (!inputEl) return;
        this._currentInput = inputEl;
        this._currentHiddenId = hiddenId;
        this._currentOnPick = onPick;
        const elderId = inputEl.dataset.elderId;
        if (!elderId) { App.toast('请先选择关联成员'); return; }
        this._loadAndRender(elderId, '');
    },

    // 手动输入时按关键词过滤
    onInput(inputEl, hiddenId, onPick) {
        this._currentInput = inputEl;
        this._currentHiddenId = hiddenId;
        this._currentOnPick = onPick;
        const elderId = inputEl.dataset.elderId;
        if (!elderId) return;
        this._loadAndRender(elderId, this._query(inputEl));
    },

    async _loadAndRender(elderId, q) {
        try {
            const res = await Api.records.getAll(elderId);
            const all = (res.records || []);
            // 近一年内（含今天），visitDate 为 YYYY-MM-DD，可直接字符串比较
            const now = new Date();
            const oneYearAgoStr = `${now.getFullYear() - 1}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            // 关联病历：只显示“病历”类型，且限近一年内
            const records = all.filter(r => {
                if (r.type !== '病历') return false;
                if (!r.visitDate) return false;
                return r.visitDate >= oneYearAgoStr;
            });
            this._records = records;
            this._render(q, records);
        } catch (e) {
            App.toast('加载历史病历失败，请重试');
        }
    },

    _render(q, records) {
        const inputEl = this._currentInput;
        if (!inputEl) return;
        let box = inputEl.parentNode.querySelector('.record-suggest');
        if (!box) {
            box = document.createElement('div');
            box.className = 'record-suggest';
            inputEl.parentNode.style.position = 'relative';
            inputEl.parentNode.appendChild(box);
            box.onmousedown = (e) => e.preventDefault();
        }
        const qlower = (q || '').toLowerCase();
        const filtered = qlower
            ? records.filter(r => {
                const text = [r.visitDate, r.hospital, r.department, r.doctor].join(' ').toLowerCase();
                return text.includes(qlower);
            })
            : records;
        this._filtered = filtered;
        const selectedId = (document.getElementById(this._currentHiddenId || '') || {}).value || '';

        const defaultItem = `<div class="record-suggest-item record-suggest-default${selectedId ? '' : ' suggest-item-active'}" onclick="RecordSuggest._pick(-1)">无匹配，同步创建</div>`;
        const items = filtered.map((r, i) => {
            const parts = [r.visitDate, r.hospital, r.department, r.doctor].filter(p => p && String(p).trim()).join(' | ');
            const active = String(r.id) === selectedId ? ' suggest-item-active' : '';
            return `<div class="record-suggest-item${active}" onclick="RecordSuggest._pick(${i})">${this._esc(parts)}</div>`;
        }).join('');
        const emptyTip = filtered.length === 0
            ? (q
                ? '<div class="record-suggest-item record-suggest-empty">未找到匹配病历</div>'
                : '<div class="record-suggest-item record-suggest-empty">近一年内暂无可选病历，保存时将自动创建</div>')
            : '';
        box.innerHTML = defaultItem + items + emptyTip;
        box.style.display = 'block';
    },

    _pick(index) {
        const inputEl = this._currentInput;
        const hiddenId = this._currentHiddenId;
        const onPick = this._currentOnPick;
        const r = index === -1 ? null : (this._filtered || [])[index];
        const recordId = r ? String(r.id) : '';
        const label = r
            ? [r.visitDate, r.hospital, r.department, r.doctor].filter(p => p && String(p).trim()).join(' | ')
            : '';
        if (inputEl) inputEl.value = label || '无匹配，同步创建';
        if (hiddenId) {
            const h = document.getElementById(hiddenId);
            if (h) h.value = recordId;
        }
        this._hide();
        if (typeof onPick === 'function') onPick(recordId);
    },

    _hide() {
        document.querySelectorAll('.record-suggest').forEach(b => b.style.display = 'none');
    },

    _esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
};

// ========== 开药倒计时「剩余天数」计算 ==========
// 单纯按当前余量换算天数：用于库存已确认随消耗逐日递减的场景。
// 首页倒计时两条分支统一走 js/refill.js 的 calcRefillDaysFromStock（余量口径 + 时间口径协同），
// 避免 autoConsume 未扣减时余量是静态快照、天数卡住不变、建议日期天天往后涨。
function calcRefillDays(qty, packDays) {
    const q = Number(qty) || 0;
    const p = Number(packDays) || 0;
    if (q <= 0) return 0;
    return Math.max(0, Math.floor(q * p + 1e-6));
}

// 开药倒计时「建议开药日」= 今天 + 剩余天数（本地日期），实现见 js/refill.js。
// 天数逐日 -1 时，这个日期会稳定指向同一天；只有天数不变它才会天天往后涨。
function calcRefillDate(today, daysLeft) {
    if (typeof calcRefillDateFromModel === 'function') return calcRefillDateFromModel(today, daysLeft);
    const d = new Date(today);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + Math.max(1, Number(daysLeft) || 0));
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

// ========== 用药计划「结束日期」校验 ==========
// 用户可能忘了及时点结束，所以结束日期要能往前补填，但：
//   不能早于开始服药日期（那段时间确实在吃），也不能晚于今天（未来的还没发生）。
// 全是 YYYY-MM-DD 本地日期字符串，直接字符串比较即可；别用 new Date() 比，会被时区带偏。
function validateMedEndDate(endDate, startDate, today) {
    const isDate = (s) => typeof s === 'string' && new RegExp('^[0-9]{4}-[0-9]{2}-[0-9]{2}$').test(s);
    if (!isDate(endDate)) return '请选择结束日期';
    if (isDate(startDate) && endDate < startDate) return '结束日期不能早于开始服药日期（' + startDate + '）';
    if (isDate(today) && endDate > today) return '结束日期不能晚于今天';
    return '';
}

// ========== 用药计划「每次剂量 / 每日次数」必填（Issue #36） ==========
// 两个字段都必须填：剂量空着算不出库存消耗，次数空着会被兜成 1 次/日，
// 用户以为填了其实没存，所以添加和编辑都拦一道。返回 '' 表示通过。
function validateMedDoseAndFreq(doseAmount, frequency) {
    const doseStr = String(doseAmount == null ? '' : doseAmount).trim();
    if (!doseStr) return '请填写每次剂量';
    const dose = Number(doseStr);
    if (!isFinite(dose) || dose <= 0) return '每次剂量需为大于 0 的数字';
    const freqStr = String(frequency == null ? '' : frequency).trim();
    if (!freqStr) return '请填写每日次数';
    const freq = Number(freqStr);
    if (!Number.isInteger(freq) || freq < 1 || freq > 4) return '每日次数需为 1~4 的整数';
    return '';
}

// ========== 日历选择器组件 ==========
// 用法：<input type="text" readonly onclick="CalendarPicker.attach(this)" placeholder="点击选择日期">
// 限制范围：CalendarPicker.attach(this, {max:'today'}) 或 {max:'2030-12-31', min:'2020-01-01'}
// 支持点击标题"2026年 8月"切换到月份/年份选择视图，可快速跳年跳月
const CalendarPicker = {
    _view: 'days',   // days | months | years
    _year: 0,
    _month: 0,       // 0-11
    _target: null,
    _max: null,
    _min: null,

    _pad(n) { return String(n).padStart(2, '0'); },
    _toStr(y, m, d) { return `${y}-${this._pad(m + 1)}-${this._pad(d)}`; },
    _parse(s) { if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null; const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); },

    attach(inputEl, opts) {
        opts = opts || {};
        this._target = inputEl;
        this._max = opts.max === 'today' ? new Date() : (opts.max ? this._parse(opts.max) : null);
        this._min = opts.min === 'today' ? new Date() : (opts.min ? this._parse(opts.min) : null);
        const cur = this._parse(inputEl.value);
        const today = new Date();
        this._year = cur ? cur.getFullYear() : today.getFullYear();
        this._month = cur ? cur.getMonth() : today.getMonth();
        this._view = 'days';
        this._render();
    },

    close() { const el = document.getElementById('calendarOverlay'); if (el) el.remove(); this._target = null; },

    _toggleView() {
        this._view = this._view === 'days' ? 'months' : (this._view === 'months' ? 'years' : 'days');
        this._render();
    },
    _prevYear() { this._year--; this._render(); },
    _nextYear() { this._year++; this._render(); },
    _prevMonth() { this._month--; if (this._month < 0) { this._month = 11; this._year--; } this._render(); },
    _nextMonth() { this._month++; if (this._month > 11) { this._month = 0; this._year++; } this._render(); },
    _prevYearGroup() { this._year -= 12; this._render(); },
    _nextYearGroup() { this._year += 12; this._render(); },

    _pickYear(y) { this._year = y; this._view = 'months'; this._render(); },
    _pickMonth(m) { this._month = m; this._view = 'days'; this._render(); },
    _pickDay(d) {
        const val = this._toStr(this._year, this._month, d);
        if (this._target) { this._target.value = val; if (typeof this._target.onchange === 'function') this._target.onchange(); }
        this.close();
    },
    _today() { const t = new Date(); this._year = t.getFullYear(); this._month = t.getMonth(); this._pickDay(t.getDate()); },
    _clear() { if (this._target) this._target.value = ''; this.close(); },

    _isDisabled(y, m, d) {
        const date = new Date(y, m, d);
        if (this._max && date > this._max) return true;
        if (this._min && date < this._min) return true;
        return false;
    },

    _daysHtml(sel) {
        const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
        const firstDow = new Date(this._year, this._month, 1).getDay(); // 0=周日
        const startOffset = firstDow === 0 ? 6 : firstDow - 1;          // 周一为首
        const daysInMonth = new Date(this._year, this._month + 1, 0).getDate();
        const cells = [];
        for (let i = 0; i < startOffset; i++) cells.push('<div class="cal-cell cal-empty"></div>');
        for (let d = 1; d <= daysInMonth; d++) {
            const val = this._toStr(this._year, this._month, d);
            const isSel = val === sel;
            const dis = this._isDisabled(this._year, this._month, d);
            cells.push(`<div class="cal-cell${isSel ? ' cal-sel' : ''}${dis ? ' cal-dis' : ''}"${dis ? '' : ` onclick="CalendarPicker._pickDay(${d})"`}>${d}</div>`);
        }
        return `<div class="cal-grid">${weekdays.map(w => `<div class="cal-dow">${w}</div>`).join('')}${cells.join('')}</div>`;
    },

    _monthsHtml(sel) {
        const cells = [];
        for (let m = 0; m < 12; m++) {
            const isSel = sel && parseInt(sel.slice(5, 7)) === m + 1 && parseInt(sel.slice(0, 4)) === this._year;
            cells.push(`<div class="cal-cell${isSel ? ' cal-sel' : ''}" onclick="CalendarPicker._pickMonth(${m})">${m + 1}月</div>`);
        }
        return `<div class="cal-grid cal-grid-4">${cells.join('')}</div>`;
    },

    _yearsHtml(sel) {
        const start = this._year - (this._year % 12);
        const cells = [];
        for (let i = 0; i < 12; i++) {
            const y = start + i;
            const isSel = sel && parseInt(sel.slice(0, 4)) === y;
            cells.push(`<div class="cal-cell${isSel ? ' cal-sel' : ''}" onclick="CalendarPicker._pickYear(${y})">${y}</div>`);
        }
        return `<div class="cal-grid cal-grid-4">${cells.join('')}</div>`;
    },

    _render() {
        let overlay = document.getElementById('calendarOverlay');
        const sel = this._target ? this._target.value : '';
        const title = this._view === 'days' ? `${this._year}年 ${this._month + 1}月`
            : this._view === 'months' ? `${this._year}年`
            : `${this._year - (this._year % 12)} - ${this._year - (this._year % 12) + 11}`;
        let navHtml;
        if (this._view === 'days') {
            navHtml = `<button type="button" class="cal-nav" onclick="CalendarPicker._prevYear()" title="上一年">‹‹</button>
                <button type="button" class="cal-nav" onclick="CalendarPicker._prevMonth()" title="上月">‹</button>
                <div class="cal-title" onclick="CalendarPicker._toggleView()">${title}</div>
                <button type="button" class="cal-nav" onclick="CalendarPicker._nextMonth()" title="下月">›</button>
                <button type="button" class="cal-nav" onclick="CalendarPicker._nextYear()" title="下一年">››</button>`;
        } else if (this._view === 'months') {
            navHtml = `<button type="button" class="cal-nav" onclick="CalendarPicker._prevYear()" title="上一年">‹</button>
                <div class="cal-title" onclick="CalendarPicker._toggleView()">${title}</div>
                <button type="button" class="cal-nav" onclick="CalendarPicker._nextYear()" title="下一年">›</button>`;
        } else {
            navHtml = `<button type="button" class="cal-nav" onclick="CalendarPicker._prevYearGroup()" title="上一组">‹</button>
                <div class="cal-title" onclick="CalendarPicker._toggleView()">${title}</div>
                <button type="button" class="cal-nav" onclick="CalendarPicker._nextYearGroup()" title="下一组">›</button>`;
        }
        const body = this._view === 'days' ? this._daysHtml(sel) : (this._view === 'months' ? this._monthsHtml(sel) : this._yearsHtml(sel));
        // 仅在首次创建浮层框架（此时播放一次入场动画）；之后翻月/翻年只局部更新 header/body，
        // 避免整体重建导致 calSlideUp 动画反复重放而产生闪烁。
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'calendarOverlay';
            overlay.innerHTML = `
                <div class="cal-mask" onclick="if(event.target===this)CalendarPicker.close()">
                    <div class="cal-panel" onclick="event.stopPropagation()">
                        <div class="cal-header"></div>
                        <div class="cal-body"></div>
                        <div class="cal-footer">
                            <button type="button" class="cal-btn" onclick="CalendarPicker._today()">今天</button>
                            <button type="button" class="cal-btn" onclick="CalendarPicker._clear()">清除</button>
                            <button type="button" class="cal-btn cal-btn-primary" onclick="CalendarPicker.close()">完成</button>
                        </div>
                    </div>
                </div>`;
            document.body.appendChild(overlay);
        }
        overlay.querySelector('.cal-header').innerHTML = navHtml;
        overlay.querySelector('.cal-body').innerHTML = body;
    }
};

// ========== 应用主体 ==========
// ========== 就诊记录自动关联（纯逻辑，供回归测试 eval 提取） ==========
// 按「就诊日期 + 科室(+医生)」缩小候选病历。
// 医生：任一方缺失即不参与比较 —— OCR 常漏解析医生，或只解析出姓氏，
// 若当作硬条件会把本可关联的病历整条筛掉（M1 回归点）。
function filterRecordCandidates(records, visitDate, department, doctor) {
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '').trim();
  const vd = norm(visitDate);
  const dept = norm(department);
  const doc = norm(doctor);
  if (!vd || !dept) return [];
  // 姓氏 vs 全名也算同一个人（处方笺只印姓氏「王」，病历里可能记全名）
  const sameDoctor = (a, b) => a === b || a.startsWith(b) || b.startsWith(a);
  return (records || []).filter(r =>
    norm(r.visitDate) === vd &&
    norm(r.department) === dept &&
    (!doc || !norm(r.doctor) || sameDoctor(norm(r.doctor), doc))
  );
}

// OCR 报告 / 处方 弹框里「关联病历」相关字段的 id 映射
// 两个表单字段命名不同，集中在一处避免散落各处时改漏
const OCR_RELATED_IDS = {
  report: {
    elderId: 'ocr-record-elder', dateId: 'ocr-record-date',
    hospId: 'ocr-hospital', deptId: 'ocr-department', doctorId: 'ocr-doctor',
    hiddenId: 'ocr-record-related'
  },
  prescription: {
    elderId: 'ocr-med-elder', dateId: 'ocr-med-visitdate',
    hospId: 'ocr-med-hospital', deptId: 'ocr-med-dept', doctorId: 'ocr-med-doctor',
    hiddenId: 'ocr-med-related'
  }
};

// ========== 记住账号密码 ==========
// 手机上是安卓 WebView 打开本应用：WebView 若没调用 setDomStorageEnabled(true)，
// localStorage 只在内存里，APP 一重启就没了 —— 那样"记住密码"等于没做。
// 所以这里同时写一份 cookie（WebView 默认接受 cookie，且落盘持久化），
// 读取时 localStorage 优先、cookie 兜底，两边取到任一即可。
// 注意：cookie 里的密码会随请求头带到服务端（见 MODULES.md 登录模块的风险说明）。
const REMEMBER_KEY = 'fh_remember';
const RememberCreds = {
    TTL_SECONDS: 365 * 24 * 3600,

    // 存储结构：{ accounts: [{ phone, password, name, lastAt }], autoLogin: true }
    // 一台手机上可能记住多个账号（家里几个人轮流用），所以存的是列表不是单个；
    // list()[0] 是最近登录过的那个。autoLogin=false 表示上次是「主动退出」，下次要让用户自己选。
    _load() {
        let raw = null;
        try { raw = localStorage.getItem(REMEMBER_KEY); } catch (e) { /* 隐私模式等，忽略 */ }
        if (!raw) raw = this._readCookie();
        if (!raw) return { accounts: [], autoLogin: true };
        try {
            const d = JSON.parse(raw);
            if (!d) return { accounts: [], autoLogin: true };
            // 兼容旧格式：那时只存了一个 { phone, password }
            const rawAccounts = Array.isArray(d.accounts) ? d.accounts : (d.phone ? [d] : []);
            const accounts = rawAccounts
                .filter(a => a && a.phone)
                .map(a => ({
                    phone: String(a.phone),
                    password: String(a.password || ''),
                    name: a.name ? String(a.name) : '',
                    lastAt: Number(a.lastAt) || 0,
                }));
            return { accounts, autoLogin: d.autoLogin !== false };
        } catch (e) { return { accounts: [], autoLogin: true }; }
    },

    _save(data) {
        const raw = JSON.stringify(data);
        try { localStorage.setItem(REMEMBER_KEY, raw); } catch (e) { /* 配额满等，忽略 */ }
        this._writeCookie(raw, this.TTL_SECONDS);
    },

    // 记住的账号列表，最近登录的排在最前
    list() {
        return this._load().accounts.slice().sort((a, b) => b.lastAt - a.lastAt);
    },

    // 最近登录的那个（自动登录 / 登录页回填用它）
    getLast() {
        const list = this.list();
        return list.length ? list[0] : null;
    },

    get(phone) {
        return this.list().find(a => a.phone === String(phone)) || null;
    },

    // 登录成功后调用：已存在则更新密码与登录时间，不存在则新增（不会重复）
    save(phone, password, name) {
        const data = this._load();
        const p = String(phone);
        // 严格递增：同一毫秒内连续登录两个账号时，list() 的排序不会并列（否则「最近登录的」会飘）
        const maxAt = data.accounts.reduce((m, a) => Math.max(m, a.lastAt || 0), 0);
        const lastAt = Math.max(Date.now(), maxAt + 1);
        const acc = data.accounts.find(a => a.phone === p);
        if (acc) {
            acc.password = String(password);
            if (name) acc.name = String(name);
            acc.lastAt = lastAt;
        } else {
            data.accounts.push({ phone: p, password: String(password), name: name ? String(name) : '', lastAt });
        }
        data.autoLogin = true; // 手动登录成功 → 恢复自动登录
        this._save(data);
    },

    // 忘记某一个账号（列表里点 ×），其他账号不受影响
    remove(phone) {
        const data = this._load();
        data.accounts = data.accounts.filter(a => a.phone !== String(phone));
        if (!data.accounts.length) { this.clear(); return; }
        this._save(data);
    },

    clear() {
        try { localStorage.removeItem(REMEMBER_KEY); } catch (e) { /* 忽略 */ }
        this._writeCookie('', 0);
    },

    // 主动退出登录：记住的账号都留着，但下次打开不再自动登录（用户多半是要换号）
    pauseAutoLogin() {
        if (!this.list().length) return;
        const data = this._load();
        data.autoLogin = false;
        this._save(data);
    },

    // 是否允许自动登录：得有记住的账号，且上次不是主动退出
    autoLoginAllowed() {
        return this.list().length > 0 && this._load().autoLogin !== false;
    },

    _writeCookie(raw, maxAge) {
        try {
            document.cookie = `${REMEMBER_KEY}=${encodeURIComponent(raw)};path=/;max-age=${maxAge}`;
        } catch (e) { /* 忽略 */ }
    },

    _readCookie() {
        try {
            const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + REMEMBER_KEY + '=([^;]*)'));
            return m ? decodeURIComponent(m[1]) : null;
        } catch (e) { return null; }
    },
};

const App = {
    state: {
        currentPage: 'login',
        currentMemberId: null,
        members: [],
        amFamilyAdmin: false,   // 当前家庭组内的管理员身份（后端 GET /elders 下发，不看全局 users.role）
        user: null,
        family: null,
        families: [],
        pageHistory: [],
    },

    init() {
        // 表单下拉统一收养为自研 picker（原生 select 选项层是系统 UI，字号/圆角改不了）
        this._initSelectAdoption();
        // 输入停顿后自动存草稿：刷新/误触返回后重新进入表单能恢复未提交的内容
        document.addEventListener('input', (e) => FormDraft.scheduleSave(e.target), true);
        document.addEventListener('change', (e) => FormDraft.scheduleSave(e.target), true);
        // 有弹框时拦截整页刷新（误触浏览器刷新按钮）——弹框里通常正是未提交的表单。
        // 注意：靠 beforeunload 拦「下拉刷新」会让浏览器的刷新动图卡住不消失，
        // 所以下拉刷新改由下面的手势拦截处理，这里只兜住非手势触发的刷新。
        window.addEventListener('beforeunload', (e) => {
            if (!App._hasBlockingOverlay()) return;
            e.preventDefault();
            e.returnValue = '';
        });
        // 兜底：下拉刷新触发 beforeunload 且用户「留在本页」后，刷新动图可能卡死，2 秒后强制复位
        window.addEventListener('beforeunload', () => {
            if (!App._hasBlockingOverlay()) return;
            setTimeout(() => App._clearStuckPTR(), 2000);
        });
        this._preventPullToRefresh();
        this._ptrSavedScrollY = 0;
        // 弹框/下拉层打开时锁定下拉刷新（遮罩 touch-action:none，背景不响应手势）
        this._syncPtrLock();
        if (!this._ptrObserver) {
            this._ptrObserver = new MutationObserver(() => this._syncPtrLock());
            this._ptrObserver.observe(document.body, { attributes: true, subtree: true, childList: true, characterData: true });
        }
        const savedUser = localStorage.getItem(USER_KEY);
        const token = localStorage.getItem(TOKEN_KEY);
        if (savedUser && token) {
            try { this.state.user = JSON.parse(savedUser); } catch {}
        }
        this.updateTime();
        setInterval(() => this.updateTime(), 60000);
        if (this.state.user) {
            this.loadData().then(() => { this._restoreLastView(); ReminderBridge.sync(); })
                .catch(() => { this.switchPage('login'); this.autoLogin(); });
        } else {
            this.switchPage('login');
            this.autoLogin();
        }
    },

    updateTime() {
        const now = new Date();
        const h = now.getHours().toString().padStart(2, '0');
        const m = now.getMinutes().toString().padStart(2, '0');
        const el = document.getElementById('statusTime');
        if (el) el.textContent = `${h}:${m}`;
    },

    async loadData() {
        try {
            const eldersRes = await Api.elders.getAll();
            this.state.members = eldersRes.elders || [];
            // 当前家庭组内的管理员身份以后端判定为准（家族角色，不是全局 users.role）
            this.state.amFamilyAdmin = !!eldersRes.amFamilyAdmin;
            this._resolveCurrentMember();
            try {
                const profileRes = await Api.auth.profile();
                this.state.family = profileRes.family;
                if (Array.isArray(profileRes.families)) {
                    this.state.families = profileRes.families;
                }
                if (profileRes.user?.familyId) {
                    window.__currentFamilyId = profileRes.user.familyId;
                }
            } catch {}
            this.updateHeader();
        } catch (err) {
            console.error('加载数据失败:', err);
        }
    },

    // 当前查看成员若已不在成员列表里（切换家庭组、成员被移出、档案被删除等），
    // 回落到本人的 self 档案，避免 getCurrentMember() 返回 null 让首页落到「暂无成员」空态。
    // 注意：不能用「currentMemberId 为空才重算」的写法，那样切换家庭组后仍停留在旧家庭的成员上。
    _resolveCurrentMember() {
        const members = this.state.members || [];
        if (this.state.currentMemberId && members.some(m => m.id === this.state.currentMemberId)) {
            return; // 仍然有效，保持用户当前查看的对象
        }
        const self = members.find(m => m.relation === 'self' && m.user_id === this.state.user?.id);
        this.state.currentMemberId = self ? self.id : (members[0]?.id || null);
        if (this.state.currentMemberId) {
            try { localStorage.setItem('fh_lastMember', this.state.currentMemberId); } catch (e) { /* 隐私模式下忽略 */ }
        } else {
            try { localStorage.removeItem('fh_lastMember'); } catch (e) { /* 隐私模式下忽略 */ }
        }
    },

    getCurrentMember() {
        return this.state.members.find(m => m.id === this.state.currentMemberId) || null;
    },

    // 计算年龄（根据 birth_date，不足则回退到 age 字段）
    _calcAge(member) {
        if (!member) return 0;
        if (member.birthDate || member.birth_date) {
            const bd = new Date(member.birthDate || member.birth_date);
            if (!isNaN(bd.getTime())) {
                const today = new Date();
                let age = today.getFullYear() - bd.getFullYear();
                const mDiff = today.getMonth() - bd.getMonth();
                if (mDiff < 0 || (mDiff === 0 && today.getDate() < bd.getDate())) age--;
                return Math.max(0, age);
            }
        }
        return Number(member.age) || 0;
    },

    // 根据成员信息返回 { icon, bgClass, group }
    // 3 个年龄组（学生<18、上班族 18-60、老人>60） × 2 种性别 = 6 种
    _avatarMeta(member) {
        if (!member) return { icon: 'fa-user', bgClass: 'avatar-bg-unknown', group: '未知' };
        const age = this._calcAge(member);
        const gender = String(member.gender || member.Gender || '未知').trim();
        const isFemale = gender === '女';
        const isMale = gender === '男';
        let group;
        if (age > 0 && age < 18) group = 'kid';
        else if (age >= 18 && age <= 60) group = 'adult';
        else if (age > 60) group = 'elder';
        else group = 'adult'; // 年龄未知默认上班族

        let icon;
        if (group === 'kid') icon = isFemale ? 'fa-child-dress' : 'fa-child';
        else if (group === 'adult') icon = isFemale ? 'fa-person-dress' : 'fa-user-tie';
        else icon = isFemale ? 'fa-person-dress' : 'fa-person-cane';

        let bgClass;
        if (isMale) bgClass = `avatar-bg-male-${group}`;
        else if (isFemale) bgClass = `avatar-bg-female-${group}`;
        else bgClass = `avatar-bg-male-${group}`; // 性别未知按男处理

        return { icon, bgClass, group };
    },

    // 判断是否是登录用户本人
    _isSelfMember(member) {
        if (!member) return false;
        return member.relation === 'self' && member.user_id === this.state.user?.id;
    },

    // 渲染头像 HTML（尺寸：xl/68大头像 lg/header-40 md/下拉-32 sm/28 xs/24）
    renderAvatar(member, size = 'md', extraClass = '') {
        try {
            const meta = this._avatarMeta(member);
            const selfBadge = this._isSelfMember(member) ? '<span class="self-badge">我</span>' : '';
            const isUnknown = meta.bgClass === 'avatar-bg-unknown';
            const sizeClass = size === 'xl' ? 'avatar-large' : (size === 'lg' ? 'avatar-icon' : 'avatar-small');
            const iconFontSize = size === 'xl' ? '32px' : (size === 'lg' ? '22px' : undefined);
            const styleStr = iconFontSize && isUnknown ? `style="font-size:${iconFontSize};font-weight:700;"` : '';
            const nameTitle = String(member?.name || '').replace(/"/g, '&quot;');
            const fallback = isUnknown
                ? `<span ${styleStr}>${member?.name?.charAt?.(0) || '?'}</span>`
                : `<i class="fas ${meta.icon}"${iconFontSize && !isUnknown ? ` style="font-size:${iconFontSize};"` : ''}></i>`;
            return `<div class="${sizeClass} ${meta.bgClass} ${extraClass}" title="${nameTitle}">${fallback}${selfBadge}</div>`;
        } catch (e) {
            // 保底：灰色首字母圆
            return `<div class="avatar-small avatar-bg-unknown ${extraClass}" title="成员"><span>${member?.name?.charAt?.(0) || '?'}</span></div>`;
        }
    },

    // 刷新右上角当前成员的头像（不是成员下拉的头像）
    _refreshHeaderAvatar() {
        try {
            const box = document.querySelector('.header-right .avatar-icon');
            if (!box) return;
            const current = this.getCurrentMember();
            const meta = this._avatarMeta(current);
            const isUnknown = meta.bgClass === 'avatar-bg-unknown';
            // 重置 class 背景（移除旧 avatar-bg-* 旧 icon）
            box.className = `avatar-icon ${meta.bgClass}`;
            const selfBadge = this._isSelfMember(current) ? '<span class="self-badge">我</span>' : '';
            box.innerHTML = isUnknown
                ? `<span style="font-size:18px;font-weight:700;color:inherit;">${current?.name?.charAt?.(0) || '?'}</span>${selfBadge}`
                : `<i class="fas ${meta.icon}" style="font-size:22px;"></i>${selfBadge}`;
        } catch (e) {
            // 出错则不显示头像内容，不阻断其他渲染
            console.warn('refreshHeaderAvatar error:', e);
        }
    },

    updateHeader() {
        const familyNameEl = document.getElementById('currentFamilyName');
        const memberNameEl = document.getElementById('headerUsername');
        familyNameEl.textContent = this.state.family ? this.state.family.name : '我的家庭';
        const current = this.getCurrentMember();
        if (memberNameEl) {
            memberNameEl.textContent = current ? current.name : '';
        }
        this._refreshHeaderAvatar();
        this.updateNavState();
    },

    _isViewingSelf() {
        const current = this.getCurrentMember();
        return current && current.relation === 'self' && current.user_id === this.state.user?.id;
    },

    // 手动添加的成员：没有绑定登录账号（ elders.user_id 为空），一般是老人或小孩。
    // 这类成员家庭组内人人可编辑；只有家庭管理员能删（删=转注册账号后解绑）。
    _isManualMember(member) {
        if (!member) return false;
        if (member.relation === 'self') return false;
        return member.isManual !== undefined ? !!member.isManual : !member.user_id;
    },

    // 检查当前用户是否可以修改指定成员（或当前查看成员）的资料
    // 规则：1. 是自己的档案；2. 手动添加的成员（无登录账号）家庭组内人人可改；
    //      3. 其他注册成员需要对方授权 canModifyHim=true
    _canModifyMember(memberOrId) {
        let member;
        if (typeof memberOrId === 'string') {
            member = this.state.members.find(m => m.id === memberOrId);
        } else {
            member = memberOrId || this.getCurrentMember();
        }
        if (!member) return false;
        // 自己的档案始终可修改
        if (member.relation === 'self' && member.user_id === this.state.user?.id) {
            return true;
        }
        // 手动添加的成员：家庭组内人人可编辑，不做授权控制
        if (this._isManualMember(member)) return true;
        // 其他注册成员需要对方授权 canModifyHim=true
        return !!member.canModifyHim;
    },

    // 快捷方法：检查是否可以修改当前查看的成员
    _canModifyCurrent() {
        return this._canModifyMember();
    },

    updateNavState() {
        const profileBtn = document.querySelector('.bottom-nav .nav-item[data-page="profile"]');
        if (!profileBtn) return;
        const canViewSelf = this._isViewingSelf();
        if (!canViewSelf) {
            profileBtn.classList.add('disabled');
            profileBtn.removeAttribute('onclick');
            profileBtn.addEventListener('click', this._disabledProfileHandler);
        } else {
            profileBtn.classList.remove('disabled');
            profileBtn.setAttribute('onclick', "App.switchPage('profile')");
            profileBtn.removeEventListener('click', this._disabledProfileHandler);
        }
    },

    _disabledProfileHandler(e) {
        e.preventDefault();
        e.stopPropagation();
        App.toast('查看他人资料时不可进入"我的"页面');
    },

    switchPage(page) {
        if (!this.state.user && page !== 'login') { this.switchPage('login'); return; }
        // 非本人时禁止进入 profile 页面
        if (page === 'profile' && !this._isViewingSelf()) {
            this.toast('查看他人资料时不可进入"我的"页面');
            return;
        }
        // 从提醒通知进入（#home）时，直接显示首页用药计划，不恢复上次停留的页面
        if (window.location.hash === '#home') {
            try { localStorage.removeItem('fh_lastPage'); } catch (e) { /* 隐私模式下忽略 */ }
            try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) { /* ignore */ }
        }
        if (page !== 'login' && page !== this.state.currentPage) {
            this.state.pageHistory.push(this.state.currentPage);
        }
        this.state.currentPage = page;
        if (page !== 'login') localStorage.setItem('fh_lastPage', page);

        document.querySelectorAll('.bottom-nav .nav-item').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.page === page);
        });

        const bottomNav = document.getElementById('bottomNav');
        const appHeader = document.querySelector('.app-header');
        bottomNav.style.display = page === 'login' ? 'none' : 'flex';
        appHeader.style.display = page === 'login' ? 'none' : 'flex';

        const main = document.getElementById('mainContent');
        main.innerHTML = `<div class="page active" id="page-${page}">${this.renderPage(page)}</div>`;
        main.scrollTop = 0;
        // 回填上次未提交的内容（只填当前为空的字段，服务端/OCR 预填的值不会被覆盖）
        FormDraft.restore(main);
        // 调用页面的 afterRender 异步钩子
        const pageObj = this._getPageObj(page);
        if (pageObj && typeof pageObj.afterRender === 'function') {
            pageObj.afterRender();
        }
    },

    _getPageObj(page) {
        const map = { drugInfo: PageDrugInfo, drugDetail: PageDrugDetail, home: PageHome, records: PageRecords, pharmacy: PagePharmacy, profile: PageProfile, messages: PageMessages, family: PageFamily, joinFamily: PageJoinFamily, addMed: PageAddMed, addRecord: PageAddRecord, addDrug: PageAddDrug, recordDetail: PageRecordDetail, elderDetail: PageElderDetail, profileEdit: PageProfileEdit, medEdit: PageMedEdit, medHistory: PageMedHistory, chronicMeds: PageChronicMeds, feedback: PageFeedback, feedbackList: PageFeedbackList, feedbackDetail: PageFeedbackDetail, login: PageLogin };
        return map[page];
    },

    renderPage(page) {
        const pages = {
            login: () => PageLogin.render(),
            home: () => PageHome.render(),
            records: () => PageRecords.render(),
            pharmacy: () => PagePharmacy.render(),
            profile: () => PageProfile.render(),
            messages: () => PageMessages.render(),
            family: () => PageFamily.render(),
            joinFamily: () => PageJoinFamily.render(),
            addMed: () => PageAddMed.render(),
            addRecord: () => PageAddRecord.render(),
            addDrug: () => PageAddDrug.render(),
            recordDetail: () => PageRecordDetail.render(),
            elderDetail: () => PageElderDetail.render(),
            drugInfo: () => PageDrugInfo.render(),
            drugDetail: () => PageDrugDetail.render(),
            profileEdit: () => PageProfileEdit.render(),
            medEdit: () => PageMedEdit.render(),
            medHistory: () => PageMedHistory.render(),
            chronicMeds: () => PageChronicMeds.render(),
            feedback: () => PageFeedback.render(),
            feedbackList: () => PageFeedbackList.render(),
            feedbackDetail: () => PageFeedbackDetail.render(),
        };
        return (pages[page] || pages.home)();
    },

    goBack() {
        if (this.state.pageHistory.length > 0) {
            const prev = this.state.pageHistory.pop();
            this.state.currentPage = prev;
            this.switchPage(prev);
        } else {
            this.switchPage('home');
        }
    },

    toast(msg) {
        const el = document.getElementById('toast');
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
    },

    confirm(message, title) {
        return new Promise(resolve => {
            const overlay = document.getElementById('dialogOverlay');
            document.getElementById('dialogTitle').textContent = title || '提示';
            document.getElementById('dialogMessage').textContent = message;
            document.getElementById('dialogInputRow').style.display = 'none';
            document.getElementById('dialogOkBtn').textContent = '确定';
            const okBtn = document.getElementById('dialogOkBtn');
            const cancelBtn = document.getElementById('dialogCancelBtn');
            const cleanup = () => {
                overlay.classList.remove('show');
                okBtn.removeEventListener('click', onOk);
                cancelBtn.removeEventListener('click', onCancel);
            };
            const onOk = () => { cleanup(); resolve(true); };
            const onCancel = () => { cleanup(); resolve(false); };
            okBtn.addEventListener('click', onOk);
            cancelBtn.addEventListener('click', onCancel);
            overlay.classList.add('show');
        });
    },

    prompt(message, defaultValue, title) {
        return new Promise(resolve => {
            const overlay = document.getElementById('dialogOverlay');
            document.getElementById('dialogTitle').textContent = title || '提示';
            document.getElementById('dialogMessage').textContent = message;
            document.getElementById('dialogInputRow').style.display = '';
            const input = document.getElementById('dialogInput');
            input.value = defaultValue || '';
            document.getElementById('dialogOkBtn').textContent = '确定';
            const okBtn = document.getElementById('dialogOkBtn');
            const cancelBtn = document.getElementById('dialogCancelBtn');
            const cleanup = () => {
                overlay.classList.remove('show');
                okBtn.removeEventListener('click', onOk);
                cancelBtn.removeEventListener('click', onCancel);
                input.removeEventListener('keydown', onKey);
            };
            const onOk = () => { cleanup(); resolve(input.value); };
            const onCancel = () => { cleanup(); resolve(null); };
            const onKey = (e) => { if (e.key === 'Enter') onOk(); };
            okBtn.addEventListener('click', onOk);
            cancelBtn.addEventListener('click', onCancel);
            input.addEventListener('keydown', onKey);
            overlay.classList.add('show');
            setTimeout(() => input.focus(), 50);
        });
    },

    // 带日历的日期输入弹框（opts: { min, max }，值可以是 'today' 或 'YYYY-MM-DD'）
    // 返回值是 YYYY-MM-DD 字符串；取消返回 null，清空后点确定返回 ''（由调用方决定怎么处理）
    promptDate(message, defaultValue, opts, title) {
        opts = opts || {};
        return new Promise(resolve => {
            const overlay = document.getElementById('dialogOverlay');
            document.getElementById('dialogTitle').textContent = title || '提示';
            document.getElementById('dialogMessage').textContent = message;
            document.getElementById('dialogInputRow').style.display = '';
            const input = document.getElementById('dialogInput');
            input.value = defaultValue || '';
            input.readOnly = true; // 手机上原生日期控件没法跳年，统一走自研日历
            input.placeholder = '点击选择日期';
            input.style.background = '#fff';
            input.onclick = () => CalendarPicker.attach(input, opts);
            document.getElementById('dialogOkBtn').textContent = '确定';
            const okBtn = document.getElementById('dialogOkBtn');
            const cancelBtn = document.getElementById('dialogCancelBtn');
            const cleanup = () => {
                overlay.classList.remove('show');
                okBtn.removeEventListener('click', onOk);
                cancelBtn.removeEventListener('click', onCancel);
                input.readOnly = false;
                input.onclick = null;
                input.style.background = '';
                CalendarPicker.close(); // 确定时日历可能还开着
            };
            const onOk = () => { const v = (input.value || '').trim(); cleanup(); resolve(v); };
            const onCancel = () => { cleanup(); resolve(null); };
            okBtn.addEventListener('click', onOk);
            cancelBtn.addEventListener('click', onCancel);
            overlay.classList.add('show');
        });
    },


    // 自研选项弹层（替代原生 <select> 的选项层：那是系统级 UI，字号/圆角 CSS 改不动，
    // 手机上表现为特大号字 + 小圆角，与页面风格不一致）。复用 promptDate 的 dialog 容器。
    // options: [{value,label}]；选中 resolve(value)，点取消 resolve(null)（调用方保留原值）
    promptSelect(message, options, current, title) {
        return new Promise(resolve => {
            const overlay = document.getElementById('dialogOverlay');
            document.getElementById('dialogTitle').textContent = title || '请选择';
            const msg = document.getElementById('dialogMessage');
            msg.textContent = message || '';
            msg.style.display = message ? '' : 'none';
            document.getElementById('dialogInputRow').style.display = 'none';
            const list = document.getElementById('dialogSelectList');
            const okBtn = document.getElementById('dialogOkBtn');
            const cancelBtn = document.getElementById('dialogCancelBtn');
            const cleanup = () => {
                overlay.classList.remove('show');
                list.style.display = 'none';
                list.innerHTML = '';
                okBtn.style.display = '';
                msg.style.display = '';
                cancelBtn.onclick = null;
            };
            list.innerHTML = '';
            (options || []).forEach(o => {
                const isCur = String(o.value) === String(current);
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'dialog-select-item' + (isCur ? ' selected' : '');
                const sp = document.createElement('span');
                sp.textContent = o.label || o.value;
                b.appendChild(sp);
                if (isCur) {
                    const ck = document.createElement('i');
                    ck.className = 'fas fa-check';
                    b.appendChild(ck);
                }
                b.addEventListener('click', () => { cleanup(); resolve(o.value); });
                list.appendChild(b);
            });
            // 注意：.dialog-select-list 的 CSS 默认 display:none，必须显式给 'flex'
            // （display:'' 只是清空内联样式，会退回类默认值 = 隐藏）
            list.style.display = 'flex';
            okBtn.style.display = 'none';
            cancelBtn.onclick = () => { cleanup(); resolve(null); };
            overlay.classList.add('show');
        });
    },

    // 把容器内新出现的原生 <select> 收养为「展示框 + 同名隐藏 input」。
    // 下游代码不用改：getElementById(id).value 读值 / 程序赋值（DrugSuggest 自动填充、
    // 草稿回填）都落在隐藏 input 上，value/disabled 被拦截器同步到展示框外观。
    adoptSelects(root) {
        if (!root) return;
        const sels = (root.matches && root.matches('select')) ? [root]
            : (root.querySelectorAll ? Array.from(root.querySelectorAll('select')) : []);
        sels.forEach(sel => this._adoptSelect(sel));
    },

    _adoptSelect(sel) {
        if (sel.dataset.adoptedSelect) return;
        sel.dataset.adoptedSelect = '1';
        const options = Array.from(sel.options).map(o => ({ value: o.value, label: o.text }));
        const cur = sel.value;
        const curDisabled = !!sel.disabled;
        const onChangeSrc = sel.getAttribute('onchange');
        // 取 label 文案做弹层标题（在 replaceWith 前取，之后 sel 脱离文档树）
        const group = sel.closest ? sel.closest('.form-group') : null;
        const labelEl = group ? group.querySelector('label') : null;
        const capText = labelEl ? labelEl.textContent.replace(/\s*[\*＊]\s*$/, '').trim() : '';
        // 只继承布局类内联样式（flex/width），外观统一走 .select-box
        const layout = (sel.getAttribute('style') || '')
            .split(';').map(s => s.trim())
            .filter(s => /^(flex|width|max-width|min-width)\s*:/.test(s))
            .join('; ');
        const wrap = document.createElement('div');
        wrap.className = 'select-box-wrap';
        if (layout) wrap.setAttribute('style', layout);
        const box = document.createElement('div');
        box.className = 'select-box';
        const labelSpan = document.createElement('span');
        labelSpan.className = 'select-box-label';
        const arrow = document.createElement('i');
        arrow.className = 'fas fa-chevron-down select-box-arrow';
        box.append(labelSpan, arrow);
        const hidden = document.createElement('input');
        hidden.type = 'hidden';
        hidden.id = sel.id;
        hidden.dataset.adoptedSelect = '1';
        let _v = cur, _d = curDisabled;
        const syncLabel = () => {
            const o = options.find(x => x.value === _v);
            labelSpan.textContent = o ? o.label : (_v || '请选择');
            labelSpan.classList.toggle('placeholder', !_v && !o);
        };
        syncLabel();
        box.classList.toggle('locked', _d);
        // 拦截 value/disabled：程序化赋值（药品库自动填充后锁定字段、草稿回填）也要同步展示框
        Object.defineProperty(hidden, 'value', {
            get: () => _v,
            set: v => { _v = (v == null ? '' : String(v)); syncLabel(); },
        });
        Object.defineProperty(hidden, 'disabled', {
            get: () => _d,
            set: d => { _d = !!d; box.classList.toggle('locked', _d); },
        });
        box.onclick = () => {
            if (_d) return;
            App.promptSelect(capText, options, _v, capText ? '选择' + capText : '请选择').then(v => {
                if (v === null || v === undefined) return; // 取消：保留原值
                hidden.value = v; // 走 setter 同步展示框
                if (onChangeSrc) {
                    // 内联 handler 里 this 指向原 select，这里用隐藏 input 充当（调用方都只读 .value）
                    try { new Function('value', onChangeSrc).call(hidden); }
                    catch (e) { console.error('select onchange error:', e); }
                }
            });
        };
        wrap.append(box, hidden);
        sel.replaceWith(wrap);
    },

    // 页面/弹框都是动态渲染的，渲染点散落各处，用 MutationObserver 统一兜住新出现的 <select>
    _initSelectAdoption() {
        if (typeof MutationObserver === 'undefined') return;
        const obs = new MutationObserver(muts => {
            muts.forEach(m => m.addedNodes.forEach(n => {
                if (!n || n.nodeType !== 1) return;
                this.adoptSelects(n);
            }));
        });
        ['mainContent', 'modalContent'].forEach(id => {
            const el = document.getElementById(id);
            if (el) obs.observe(el, { childList: true, subtree: true });
        });
        this.adoptSelects(document.getElementById('mainContent'));
    },

    openModal(html) {
        document.getElementById('modalContent').innerHTML = html;
        document.getElementById('modalOverlay').classList.add('show');
        // 回填上次未提交的内容（只填当前为空的字段，OCR 预填的值不会被覆盖）
        FormDraft.restore(document.getElementById('modalContent'));
    },

    // 拦截移动端"下拉刷新"手势。
    // CSS 的 overscroll-behavior 在部分 webview（含微信内置浏览器）不生效，
    // 而且靠 beforeunload 拦下拉刷新会让浏览器的刷新动图卡住不消失，
    // 所以直接在手势层面拦：有弹框时，滚动容器已在顶部还继续下拉就阻止默认行为，
    // 让 pull-to-refresh 根本触发不了。
    _preventPullToRefresh() {
        let startY = 0;
        document.addEventListener('touchstart', (e) => {
            startY = (e.touches && e.touches[0] && e.touches[0].clientY) || 0;
        }, { passive: true });
        document.addEventListener('touchmove', (e) => {
            const y = (e.touches && e.touches[0] && e.touches[0].clientY) || 0;
            if (y - startY < 4) return;            // 只有明显向下拉才可能是下拉刷新，向上/轻微抖动都放行
            // 找到手指所在的滚动容器（识别原文、自研下拉列表、弹框、主内容区），让它们内部能正常滚
            const scroller = (e.target && e.target.closest)
                ? (e.target.closest('#ocrTextOverlay textarea')
                   || e.target.closest('.dialog-select-list')
                   || e.target.closest('.dialog-box')
                   || e.target.closest('.modal-content')
                   || e.target.closest('#dialogOverlay')
                   || e.target.closest('#modalOverlay')
                   || e.target.closest('#mainContent'))
                : null;
            const root = scroller || document.documentElement;
            if ((root.scrollTop || 0) > 0) return;  // 容器还没滚到顶，不拦
            // 在顶部还继续下拉 → 拦掉原生下拉刷新：否则微信/安卓 webview 会冒出刷新动图，且取消后卡住不消失
            this._ptrGestureAt = Date.now();
            if (e.cancelable) e.preventDefault();
        }, { passive: false });
    },

    // 是否有浮层/弹框打开。用于拦截刷新：有未完成的弹框时不允许整页重载。
    _hasBlockingOverlay() {
        const overlays = document.querySelectorAll('[id$="Overlay"]');
        for (const el of overlays) {
            if (el.classList.contains('show')) return true;           // modalOverlay / dialogOverlay
            if (getComputedStyle(el).display === 'none') continue;    // 已隐藏的建议类浮层
            if (el.innerHTML && el.innerHTML.trim()) return true;     // imageViewerOverlay 靠 innerHTML 填充
        }
        return false;
    },

    _syncPtrLock() {
        const lock = this._hasBlockingOverlay();
        document.documentElement.classList.toggle('ptr-locked', lock);
        this._applyBodyPtrLock(lock);
    },
    // 弹框/下拉层打开时，把 body 锁成 fixed + overflow:hidden。
    // 关键：微信/X5 的「下拉刷新」是 webview 视口级手势，只要视口还可滚动/overscroll 就会触发；
    // 单靠前端的 touchmove preventDefault + overscroll-behavior 在部分 webview 拦不住——
    // 尤其手指落在 .dialog-select-list 上时，它的 touch-action:pan-y 让 webview 抢先开始了下拉手势，
    // 此时再 preventDefault 已经太晚，于是出现「确认离开 → 留在本页 → 转圈动画卡死」。
    // 把整个视口变成不可滚动（position:fixed）后，webview 没有任何可下拉的滚动链，下拉刷新根本不会启动；
    // 而弹框内部 .dialog-select-list 的 overflow:auto + pan-y 仍可原生滚动，交互不受影响。
    // 只在窄屏（手机/微信）生效，桌面预览不被影响。
    _applyBodyPtrLock(lock) {
        const isMobile = window.matchMedia && window.matchMedia('(max-width: 440px)').matches;
        const body = document.body;
        if (lock) {
            if (isMobile && body.style.position !== 'fixed') {
                this._ptrSavedScrollY = window.scrollY || window.pageYOffset || 0;
                body.style.position = 'fixed';
                body.style.top = '-' + this._ptrSavedScrollY + 'px';
                body.style.left = '0';
                body.style.right = '0';
                body.style.width = '100%';
                body.style.overflow = 'hidden';
            }
        } else if (body.style.position === 'fixed') {
            body.style.position = '';
            body.style.top = '';
            body.style.left = '';
            body.style.right = '';
            body.style.width = '';
            body.style.overflow = '';
            if (this._ptrSavedScrollY) {
                try { window.scrollTo(0, this._ptrSavedScrollY); } catch (e) {}
            }
            this._ptrSavedScrollY = 0;
        }
    },
    _clearStuckPTR() {
        // 兜底：极端情况下「留在本页」后刷新动图仍卡死，强制复位。
        // 1) 重排 html/body，打断被卡住的 overscroll 合成动画
        const de = document.documentElement;
        const savedHtmlOverflow = de.style.overflow;
        de.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
        void de.offsetHeight;            // 强制重排
        requestAnimationFrame(() => {
            de.style.overflow = savedHtmlOverflow;
            document.body.style.overflow = '';
            // 2) 让 webview 认为手势已结束：制造一次极小幅度的滚动再还原
            try {
                const y = window.scrollY || 0;
                window.scrollTo(0, y + 1);
                window.scrollTo(0, y);
            } catch (e) {}
            // 3) 用当前浮层状态把锁定对齐一遍（浮层还在则 body 应已 fixed）
            App._syncPtrLock();
        });
    },
    closeModal() {
        document.getElementById('modalOverlay').classList.remove('show');
    },

    // OCR 识别原文全屏查看（方便查看与拷贝）
    // 支持传入 text 直接显示（如详情页查看识别内容），或从 #ocrRawText 读取（扫描表单）
    showOcrTextFullscreen(text) {
        if (typeof text !== 'string') {
            const ta = document.getElementById('ocrRawText');
            text = ta ? ta.value : '';
        }
        let overlay = document.getElementById('ocrTextOverlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'ocrTextOverlay';
            document.body.appendChild(overlay);
        }
        overlay.innerHTML = `
            <div style="position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;padding:16px;" onclick="if(event.target===this)App.closeOcrTextFullscreen()">
                <div style="background:#fff;border-radius:12px;width:100%;max-width:820px;height:92vh;display:flex;flex-direction:column;overflow:hidden;">
                    <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid #eee;">
                        <span style="font-weight:600;">识别原文</span>
                        <div>
                            <button type="button" onclick="App.copyOcrText()" style="background:transparent;color:#2563EB;border:1.5px solid #2563EB;border-radius:8px;padding:6px 12px;cursor:pointer;font-size:13px;margin-right:8px;"><i class="fas fa-copy"></i> 复制全部</button>
                            <button type="button" onclick="App.closeOcrTextFullscreen()" style="background:none;border:none;font-size:20px;cursor:pointer;color:#666;line-height:1;"><i class="fas fa-times"></i></button>
                        </div>
                    </div>
                    <textarea readonly style="flex:1;width:100%;border:none;padding:16px;font-size:14px;line-height:1.7;white-space:pre-wrap;resize:none;outline:none;font-family:inherit;color:#333;" onclick="event.stopPropagation()">${this._escAttr(text)}</textarea>
                </div>
            </div>`;
        // 浮层打开时同步锁定整页下拉刷新，但允许 textarea 内部正常滚动
        this._syncPtrLock();
    },

    closeOcrTextFullscreen() {
        const overlay = document.getElementById('ocrTextOverlay');
        if (overlay) overlay.innerHTML = '';
        this._syncPtrLock();
    },

    async copyOcrText() {
        const ta = document.querySelector('#ocrTextOverlay textarea');
        if (!ta) return;
        const text = ta.value;
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                ta.select();
                document.execCommand('copy');
            }
            this.toast('已复制到剪贴板');
        } catch (e) {
            ta.select();
            document.execCommand('copy');
            this.toast('已复制到剪贴板');
        }
    },

    // 下拉菜单：先显示家庭组切换，再显示当前家庭的成员列表
    toggleDropdown() {
        try {
            const dd = document.getElementById('familyDropdown');
            if (!dd) return;
            if (dd.classList.contains('show')) { dd.classList.remove('show'); return; }
            let html = '';
            // 家庭组切换区
            const families = this.state.families || [];
            if (families.length > 0) {
                html += '<div class="dropdown-label">家庭组</div>';
                families.forEach(f => {
                    const isCurrent = this.state.family && f.id === this.state.family.id;
                    const checked = isCurrent ? '<i class="fas fa-check check"></i>' : '';
                    const safeFid = String(f.id || '').replace(/'/g, "\\'");
                    html += `<button class="dropdown-item" onclick="App.switchFamily('${safeFid}')">
                        <div class="avatar-small" style="background:#d1e0e8;color:#1e3a5f;"><i class="fas fa-home" style="font-size:14px;"></i></div>
                        <span style="min-width:0;">${(f.name || '').replace(/</g, '&lt;')}</span>${checked}</button>`;
                });
                html += '<div class="dropdown-divider"></div>';
            }
            // 成员列表（当前家庭的成员）
            html += '<div class="dropdown-label">成员</div>';
            const currentUserId = this.state.user?.id;
            (this.state.members || []).forEach(m => {
                const checked = m.id === this.state.currentMemberId ? '<i class="fas fa-check check"></i>' : '';
                const isSelf = m && m.relation === 'self' && m.user_id === currentUserId;
                const label = isSelf ? (m.name + '（我）') : (m?.name || '');
                const safeId = m?.id ? String(m.id).replace(/'/g, "\\'") : '';
                let avatarHtml;
                try { avatarHtml = this.renderAvatar(m, 'md'); } catch (e) {
                    const ch = (m?.name || '?').charAt(0);
                    avatarHtml = `<div class="avatar-small" style="background:#d1e0e8;color:#1e3a5f;">${ch}</div>`;
                }
                html += `<button class="dropdown-item" onclick="App.selectMember('${safeId}')">
                    ${avatarHtml}
                    <span style="min-width:0;">${label.replace(/</g, '&lt;')}</span>${checked}</button>`;
            });
            html += '<div class="dropdown-divider"></div>';
            html += `<button class="dropdown-item" onclick="App.switchPage('family');document.getElementById('familyDropdown').classList.remove('show');"><i class="fas fa-cog" style="color:#2563EB;width:32px;text-align:center;"></i><span>家庭组管理</span></button>`;
            dd.innerHTML = html;
            dd.classList.add('show');
        } catch (e) {
            console.error('toggleDropdown error:', e);
            const dd = document.getElementById('familyDropdown');
            if (dd) {
                dd.innerHTML = `<div style="padding:12px 20px;color:#94a3b8;font-size:13px;">暂无数据，请刷新页面</div>`;
                dd.classList.add('show');
            }
        }
    },

    // 切换家庭组：设置 family-id header 并重新加载数据
    async switchFamily(familyId) {
        window.__currentFamilyId = familyId;
        document.getElementById('familyDropdown').classList.remove('show');
        try {
            const profileRes = await Api.auth.profile();
            this.state.family = profileRes.family;
            if (Array.isArray(profileRes.families)) {
                this.state.families = profileRes.families;
            }
        } catch {}
        await this.loadData();
        this.updateHeader();
        this.switchPage('home');
    },

    selectMember(id) {
        this.state.currentMemberId = id;
        localStorage.setItem('fh_lastMember', id);
        document.getElementById('familyDropdown').classList.remove('show');
        this.updateHeader();
        this.switchPage('home');
    },
    openScanSelector() {
        // 直接调起拍照，不再选择类型（类型由OCR文本自动判定）
        this.startScan();
    },

    closeScanSelector(e) {
        // 兼容旧调用，已无实际UI
    },

    // 从手动添加页面切换到拍照识别
    switchToScan(type) {
        this.closeModal();
        this.startScan(type);
    },

    // 后端 OCR 类型 → 中文显示名
    _ocrTypeDisplayMap: { 'record': '病历', 'report': '检查报告', 'prescription': '处方', 'drug': '药品' },
    // 中文扫描类型 → 后端 OCR 类型
    _ocrTypeMap: { '病历': 'record', '报告': 'report', '检查报告': 'report', '处方': 'prescription', '药品': 'drug' },

    // 给图片 url 拼上 token，供 <img> 鉴权访问
    _authImgUrl(url) {
        const token = localStorage.getItem(TOKEN_KEY);
        if (!token || !url) return url;
        const sep = url.includes('?') ? '&' : '?';
        return url + sep + 'token=' + encodeURIComponent(token);
    },

    // 调起相机/相册选择图片
    // source: 'camera' 直接拍照；'album' 从相册选择；默认让系统选择
    // 拍照识别每次只取一张：多选会让多张图片的 OCR 文本拼接在一起，导致类型判定与字段解析错乱
    _pickImages(source) {
        return new Promise((resolve) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*';
            if (source === 'camera') input.capture = 'environment';
            input.style.display = 'none';
            document.body.appendChild(input);
            input.addEventListener('change', () => {
                const files = Array.from(input.files || []).slice(0, 1);
                if (input.parentNode) document.body.removeChild(input);
                resolve(files);
            }, { once: true });
            // 用户取消时 change 不触发，无法可靠监听取消，保留 input 由 change 清理
            input.click();
        });
    },

    // 弹出图片来源选择（拍照 / 从相册选择）
    _pickScanSource() {
        return new Promise((resolve) => {
            this._scanSourceResolve = resolve;
            this.openModal(`
                <div style="text-align:center;padding:8px 0 4px;">
                    <h3 style="margin:0 0 16px;">选择图片来源</h3>
                    <button class="btn-primary" style="width:100%;margin-bottom:10px;" onclick="App._confirmScanSource('camera')"><i class="fas fa-camera"></i> 拍照</button>
                    <button class="btn-outline" style="width:100%;margin-bottom:10px;" onclick="App._confirmScanSource('album')"><i class="fas fa-images"></i> 从相册选择</button>
                    <button class="btn-outline" style="width:100%;color:#666;" onclick="App._cancelScanSource()">取消</button>
                </div>`);
        });
    },
    _confirmScanSource(source) {
        this.closeModal();
        const resolve = this._scanSourceResolve;
        this._scanSourceResolve = null;
        if (resolve) resolve(source);
    },
    _cancelScanSource() {
        this.closeModal();
        const resolve = this._scanSourceResolve;
        this._scanSourceResolve = null;
        if (resolve) resolve(null);
    },

    async startScan(type) {
        const memberId = this.state.currentMemberId;
        if (!memberId) { this.toast('请先选择一位成员'); return; }

        // 选择图片来源：拍照 / 从相册
        const source = await this._pickScanSource();
        if (!source) { console.log('[扫描] 用户取消选择来源'); return; }
        const files = await this._pickImages(source);
        if (!files.length) { console.log('[扫描] 用户未选择图片'); return; }
        console.log(`[扫描] 选了 ${files.length} 张图片:`, files.map(f => `${f.name}(${f.type},${f.size}bytes)`));

        // type 未指定时用 'auto'，由后端根据OCR文本自动判定类型
        const ocrType = type ? (this._ocrTypeMap[type] || 'record') : 'auto';
        console.log(`[扫描] 开始OCR识别, type=${type || '(auto)'} → ocrType=${ocrType}`);
        this.openModal(`<div class="ocr-loading"><div class="spinner"></div><h3>正在识别...</h3><p class="text-muted">上传图片并 OCR 识别中</p></div>`);

        let resp;
        try {
            resp = await Api.ocr.recognize(files, ocrType);
            console.log('[扫描] OCR响应:', { text: resp.text, parsed: resp.parsed, detectedType: resp.detectedType });
        } catch (err) {
            console.error('[扫描] OCR失败:', err);
            this.closeModal();
            this.toast(err.message || 'OCR识别失败');
            return;
        }

        // auto 模式下，用后端返回的 detectedType 确定渲染哪种表单
        const detectedType = resp.detectedType || 'record';
        const displayName = this._ocrTypeDisplayMap[detectedType] || '病历';
        console.log(`[扫描] 自动判定类型: ${detectedType} → ${displayName}`);
        // 将 detectedType 映射为中文，复用后续的 type 分支
        type = displayName;
        const parsed = resp.parsed || {};
        // 保留 File 对象，确认保存时才上传到 MinIO（符合"先识别后保存"流程）
        App._ocrFiles = files;
        App._ocrImageUrls = files.map(f => URL.createObjectURL(f));
        App._ocrConfidence = 0.9;

        // 已拍图片缩略图（本地预览，保存时才上传为附件）
        const thumbUrls = App._ocrImageUrls;
        const thumbsHtml = thumbUrls.length ? `
            <div class="form-group">
                <label>拍摄图片（保存时上传为附件）</label>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    ${thumbUrls.map((u, idx) => {
                        const urlsJson = JSON.stringify(thumbUrls).replace(/"/g, '&quot;');
                        return `<div style="width:72px;height:72px;border-radius:8px;overflow:hidden;flex-shrink:0;">
                            <img src="${u}" style="width:100%;height:100%;object-fit:cover;cursor:pointer;" onclick="ImageViewer.show(${urlsJson},${idx})">
                        </div>`;
                    }).join('')}
                </div>
            </div>` : '';
        const today = _todayLocal();
        // OCR 识别原文（参考用，便于手动核对/填写）
        const ocrTextHtml = resp.text ? `
            <div class="form-group">
                <label style="display:flex;align-items:center;justify-content:space-between;">识别原文（可参考手动核对）
                    <button type="button" onclick="App.showOcrTextFullscreen()" style="background:none;border:none;color:#2563EB;cursor:pointer;font-size:13px;padding:2px 6px;" title="全屏查看"><i class="fas fa-expand"></i> 全屏</button>
                </label>
                <textarea id="ocrRawText" readonly style="background:#f5f5f5;font-size:13px;min-height:50px;max-height:120px;white-space:pre-wrap;">${this._escAttr(resp.text)}</textarea>
            </div>` : '';

        if (type === '病历') {
            this.closeModal();
            this.openModal(`
                <div style="display:flex;align-items:center;margin-bottom:16px;">
                    <h3 style="flex:1;margin:0;">识别结果 - 病历</h3>
                    <button class="btn-outline" style="width:auto;padding:6px 12px;font-size:13px;" onclick="App.switchToScan('病历')"><i class="fas fa-camera"></i> 重新扫描</button>
                </div>
                ${thumbsHtml}
                ${ocrTextHtml}
                <div class="form-group"><label>关联成员</label><select id="ocr-record-elder">${this._memberOptions()}</select></div>
                <div class="form-group"><label>类型</label><select id="ocr-record-type"><option selected>病历</option><option>检查报告</option></select></div>
                <div class="form-group"><label>就诊日期</label><input id="ocr-record-date" type="text" readonly value="${parsed.visitDate || today}" onclick="CalendarPicker.attach(this,{max:'today'})" placeholder="点击选择日期" style="background:#fff;"></div>
                <div class="form-group"><label>医院 *</label><input id="ocr-hospital" value="${this._escAttr(parsed.hospital)}" placeholder="输入医院名称或拼音首字母" autocomplete="off" onclick="HospitalSuggest.showSuggestions(this)" oninput="HospitalSuggest.onInput(this)"></div>
                <div class="form-group"><label>科室 *</label><input id="ocr-department" value="${this._escAttr(parsed.department)}" placeholder="输入科室名称或拼音首字母" autocomplete="off" onclick="DeptSuggest.showSuggestions(this)" oninput="DeptSuggest.onInput(this)"></div>
                <div class="form-group"><label>主诉</label><textarea id="ocr-complaint" placeholder="主要症状">${this._escAttr(parsed.chiefComplaint)}</textarea></div>
                <div class="form-group"><label>诊断 *</label><input id="ocr-diagnosis" value="${this._escAttr(parsed.diagnosis)}" placeholder="诊断结果"></div>
                <div class="form-group"><label>医嘱</label><textarea id="ocr-orders" placeholder="医嘱内容">${this._escAttr(parsed.orders)}</textarea></div>
                <div class="form-group"><label>医生</label><input id="ocr-doctor" value="${this._escAttr(parsed.doctor)}" placeholder="主治医生"></div>
                <button class="btn-primary" onclick="App.saveOcrRecord()">保存病历</button>
                <button class="btn-outline" style="margin-top:8px;" onclick="App.closeModal()">取消</button>
            `);
            App._ocrMetrics = parsed.metrics || [];
            if (parsed.hospital) HospitalSuggest.matchAndFill(document.getElementById('ocr-hospital'), parsed.hospital);
            if (parsed.department) DeptSuggest.matchAndFill(document.getElementById('ocr-department'), parsed.department);
        } else if (type === '报告' || type === '检查报告') {
            this.closeModal();
            this.openModal(`
                <div style="display:flex;align-items:center;margin-bottom:16px;">
                    <h3 style="flex:1;margin:0;">识别结果 - 检查报告</h3>
                    <button class="btn-outline" style="width:auto;padding:6px 12px;font-size:13px;" onclick="App.switchToScan('报告')"><i class="fas fa-camera"></i> 重新扫描</button>
                </div>
                ${thumbsHtml}
                ${ocrTextHtml}
                <div class="form-group"><label>关联成员</label><select id="ocr-record-elder" onchange="App._onOcrElderChange(this,'report')">${this._memberOptions()}</select></div>
                <div class="form-group"><label>类型</label><select id="ocr-record-type"><option>病历</option><option selected>检查报告</option></select></div>
                <div class="form-group"><label>检查日期</label><input id="ocr-record-date" type="text" readonly value="${parsed.visitDate || today}" onclick="CalendarPicker.attach(this,{max:'today'})" placeholder="点击选择日期" style="background:#fff;"></div>
                <div class="form-group"><label>医院 *</label><input id="ocr-hospital" value="${this._escAttr(parsed.hospital)}" placeholder="如：市中心医院" onclick="HospitalSuggest.showSuggestions(this)" oninput="HospitalSuggest.onInput(this)"></div>
                <div class="form-group"><label>科室 *</label><input id="ocr-department" value="${this._escAttr(parsed.department)}" placeholder="如：影像科" onclick="DeptSuggest.showSuggestions(this)" oninput="DeptSuggest.onInput(this)"></div>
                <div class="form-group"><label>检查项目</label><input id="ocr-diagnosis" value="${this._escAttr(parsed.examName)}"></div>
                <div class="form-group"><label>检查所见</label><textarea id="ocr-findings" rows="4">${this._escAttr(parsed.findings)}</textarea></div>
                <div class="form-group"><label>报告结论</label><textarea id="ocr-conclusion" rows="3">${this._escAttr(parsed.conclusion)}</textarea></div>
                <div class="form-group"><label>医生</label><input id="ocr-doctor" value="${this._escAttr(parsed.doctor)}" placeholder="申请医生"></div>
                <div class="form-group"><label>关联病历</label><input id="ocr-record-relatedText" type="text" readonly placeholder="点击选择关联病历" autocomplete="off" onclick="RecordSuggest.showSuggestions(this,'ocr-record-related',null)" style="background:#fff;"><input type="hidden" id="ocr-record-related"><div style="font-size:12px;color:#ea7e2c;margin-top:4px;">如未选择病历记录，在保存时，将自动创建一条病历记录。</div></div>
                <button class="btn-primary" onclick="App.saveOcrRecord()">保存报告</button>
                <button class="btn-outline" style="margin-top:8px;" onclick="App.closeModal()">取消</button>
            `);
            App._ocrMetrics = [];
            if (parsed.hospital) HospitalSuggest.matchAndFill(document.getElementById('ocr-hospital'), parsed.hospital);
            if (parsed.department) DeptSuggest.matchAndFill(document.getElementById('ocr-department'), parsed.department);
            const initElder2 = document.getElementById('ocr-record-elder')?.value;
            if (initElder2) {
                this._loadRelatedRecords(initElder2, 'ocr-record-related');
                this._autoMatchRelated(OCR_RELATED_IDS.report);
            }
        } else if (type === '处方') {
            const meds = (parsed.medications && parsed.medications.length) ? parsed.medications : [{ name: '', dose: '', frequency: '每日1次', note: '' }];
            const specUnitOpts = ['g', 'mg', 'ml', 'μg'];
            const capUnitOpts = ['片', '粒', '袋', '支', '瓶', '贴'];
            const doseUnitOpts = ['mg', 'g', 'ml', 'μg', '片', '粒', '袋', '支', '贴'];
            const qtyUnitOpts = ['盒', '瓶', '件', '包'];
            const opts = arr => arr.map(u => `<option value="${u}">${u}</option>`).join('');
            const optsSel = (arr, sel) => arr.map(u => `<option value="${u}"${u === sel ? ' selected' : ''}>${u}</option>`).join('');
            const normUnit = u => (u === 'ug' ? 'μg' : u) || '';
            const medBlocks = meds.map((m, i) => {
                const p = `ocrMed${i}`;
                const freqN = this._freqTextToCount(m.frequency).frequency;
                const sdu = normUnit(m.specDosageUnit);
                const du = normUnit(m.doseUnit);
                return `
                <div style="background:#f8fafd;border-radius:12px;padding:12px;margin-bottom:8px;">
                    <div class="form-group"><label>药品${i + 1}名称 *</label><input id="${p}Name" value="${this._escAttr(m.name)}" placeholder="输入名称或拼音首字母" autocomplete="off" onclick="DrugSuggest.showSuggestions(this)" oninput="DrugSuggest.onInput(this,'${p}Code',{specDosage:'${p}SpecDosage',specDosageUnit:'${p}SpecDosageUnit',unitCapacity:'${p}UnitCap',unitCapacityUnit:'${p}UnitCapUnit',manufacturer:'${p}Manu'})"><input type="hidden" id="${p}Code"></div>
                    <div class="form-group"><label>规格（每片/袋含量） *</label><div style="display:flex;gap:8px"><input id="${p}SpecDosage" type="number" step="1" min="0" value="${m.specDosage || ''}" placeholder="如 0.25" style="flex:2"><select id="${p}SpecDosageUnit" style="flex:1">${optsSel(specUnitOpts, sdu)}</select></div></div>
                    <div class="form-group"><label>单位容量（每盒/瓶数量） *</label><div style="display:flex;gap:8px"><input id="${p}UnitCap" type="number" step="1" min="0" value="${m.unitCap || ''}" placeholder="如 20" style="flex:2"><select id="${p}UnitCapUnit" style="flex:1">${opts(capUnitOpts)}</select></div></div>
                    <div class="form-group"><label>生产厂商</label><input id="${p}Manu" value="${this._escAttr(m.manufacturer || '')}" placeholder="生产单位"></div>
                    <div class="form-group"><label>数量 *</label><div style="display:flex;gap:8px"><input id="${p}Qty" type="number" step="1" min="1" value="${m.quantity || 1}" style="flex:2"><select id="${p}QtyUnit" style="flex:1">${optsSel(qtyUnitOpts, m.quantityUnit)}</select></div></div>
                    <div class="form-group"><label>有效期</label><input id="${p}Expiry" type="text" readonly onclick="CalendarPicker.attach(this)" placeholder="点击选择日期" style="background:#fff;"></div>
                    <div class="form-group"><label>每次剂量 *</label><div style="display:flex;gap:8px"><input id="${p}DoseAmount" type="number" step="1" min="0" value="${m.doseAmount || ''}" placeholder="如 5" style="flex:2"><select id="${p}DoseUnit" style="flex:1">${optsSel(doseUnitOpts, du)}</select></div></div>
                    <div class="form-group"><label>每日次数 *</label><input id="${p}Freq" type="number" step="1" min="1" max="4" value="${freqN}" oninput="MedTimesUI.render('${p}')"></div>
                    <div class="form-group"><label>服用时间段 *</label><div id="${p}TimeSlots"></div></div>
                    <div class="form-group"><label>开始日期</label><input id="${p}Start" type="text" readonly value="${today}" onclick="CalendarPicker.attach(this,{max:'today'})" placeholder="点击选择日期" style="background:#fff;"></div>
                    <div class="form-group"><label>备注</label><input id="${p}Note" value="${this._escAttr(m.note)}" placeholder="如：餐后服用"></div>
                </div>`;
            }).join('');
            this.closeModal();
            this.openModal(`
                <div style="display:flex;align-items:center;margin-bottom:16px;">
                    <h3 style="flex:1;margin:0;">识别结果 - 处方</h3>
                    <button class="btn-outline" style="width:auto;padding:6px 12px;font-size:13px;" onclick="App.switchToScan('处方')"><i class="fas fa-camera"></i> 重新扫描</button>
                </div>
                ${thumbsHtml}
                ${ocrTextHtml}
                <div class="form-group"><label>关联成员</label><select id="ocr-med-elder" onchange="App._onOcrElderChange(this,'prescription')">${this._memberOptions()}</select></div>
                <div class="form-group"><label>就诊日期</label><input id="ocr-med-visitdate" type="text" readonly value="${this._escAttr(parsed.visitDate || today)}" onclick="CalendarPicker.attach(this,{max:'today'})" placeholder="点击选择日期" style="background:#fff;"></div>
                <div class="form-group"><label>医院 *</label><input id="ocr-med-hospital" value="${this._escAttr(parsed.hospital)}" placeholder="医院名称" autocomplete="off" onclick="HospitalSuggest.showSuggestions(this)" oninput="HospitalSuggest.onInput(this)"></div>
                <div class="form-group"><label>科室 *</label><input id="ocr-med-dept" value="${this._escAttr(parsed.department)}" placeholder="科室" autocomplete="off" onclick="DeptSuggest.showSuggestions(this)" oninput="DeptSuggest.onInput(this)"></div>
                <div class="form-group"><label>诊断</label><input id="ocr-med-diagnosis" value="${this._escAttr(parsed.diagnosis)}" placeholder="诊断"></div>
                <div class="form-group"><label>医生</label><input id="ocr-med-doctor" value="${this._escAttr(parsed.doctor)}" placeholder="主治医生"></div>
                <div class="form-group"><label>关联病历</label><input id="ocr-med-relatedText" type="text" readonly placeholder="点击选择关联病历" autocomplete="off" onclick="RecordSuggest.showSuggestions(this,'ocr-med-related',null)" style="background:#fff;"><input type="hidden" id="ocr-med-related"><div style="font-size:12px;color:#ea7e2c;margin-top:4px;">如未选择病历记录，在保存时，将自动创建一条病历记录。</div></div>
                ${medBlocks}
                <button class="btn-primary" onclick="App.saveOcrMeds()">保存</button>
                <button class="btn-outline" style="margin-top:8px;" onclick="App.closeModal()">取消</button>
            `);
            // 初始化每个药品的服用时间段
            for (let i = 0; i < meds.length; i++) {
                const p = `ocrMed${i}`;
                delete MedTimesUI._state[p];
                MedTimesUI.render(p);
            }
            App._ocrMeds = meds;
            if (parsed.hospital) HospitalSuggest.matchAndFill(document.getElementById('ocr-med-hospital'), parsed.hospital);
            if (parsed.department) DeptSuggest.matchAndFill(document.getElementById('ocr-med-dept'), parsed.department);
            // 对每个识别出的药品名进行数据库匹配：精确则自动填充规格/厂商等并置灰，不精确则显示红色提示与相似项
            // 串行 await 以避免并发渲染下拉时共享 _lastDrugs 状态错乱
            for (let i = 0; i < meds.length; i++) {
                const p = `ocrMed${i}`;
                const nameInput = document.getElementById(`${p}Name`);
                if (nameInput && meds[i].name) {
                    await DrugSuggest.matchAndFill(nameInput, meds[i].name, { specDosage: `${p}SpecDosage`, specDosageUnit: `${p}SpecDosageUnit`, unitCapacity: `${p}UnitCap`, unitCapacityUnit: `${p}UnitCapUnit`, manufacturer: `${p}Manu` });
                }
            }
            // 加载关联病历选项，并自动匹配到已有的同次就诊病历
            const initElder = document.getElementById('ocr-med-elder')?.value;
            if (initElder) {
                this._loadRelatedRecords(initElder, 'ocr-med-related');
                this._autoMatchRelated(OCR_RELATED_IDS.prescription);
            }
        } else if (type === '药品') {
            // 规格/单位容量的单位下拉：按 OCR 解析出的单位选中，避免停在默认第一项（g）
            // 未识别到单位时默认 mg / 片——药盒剂量以 mg、包装以片最为常见
            const ocrUnitOpts = (arr, sel) => arr.map(u => `<option value="${u}"${u === sel ? ' selected' : ''}>${u}</option>`).join('');
            this.closeModal();
            this.openModal(`
                <div style="display:flex;align-items:center;margin-bottom:16px;">
                    <h3 style="flex:1;margin:0;">识别结果 - 药品</h3>
                    <button class="btn-outline" style="width:auto;padding:6px 12px;font-size:13px;" onclick="App.switchToScan('药品')"><i class="fas fa-camera"></i> 重新扫描</button>
                </div>
                ${thumbsHtml}
                ${ocrTextHtml}
                <div class="form-group"><label>药品名称 *</label><input id="ocr-drug-name" value="${this._escAttr(parsed.name)}" onclick="DrugSuggest.showSuggestions(this)" oninput="DrugSuggest.onInput(this,'drugCodeHidden',{specDosage:'ocr-drug-specdosage',specDosageUnit:'ocr-drug-specdosageunit',unitCapacity:'ocr-drug-unitcap',unitCapacityUnit:'ocr-drug-unitcapunit',specification:'ocr-drug-spec',manufacturer:'ocr-drug-manufacturer'})"><input type="hidden" id="drugCodeHidden"></div>
                <div class="form-group"><label>规格（每片/袋含量） *</label><div style="display:flex;gap:8px"><input id="ocr-drug-specdosage" type="number" step="1" min="0" value="${this._escAttr(parsed.specDosage || '')}" placeholder="如 0.25" style="flex:2"><select id="ocr-drug-specdosageunit" style="flex:1">${ocrUnitOpts(['g', 'mg', 'ml', 'μg'], parsed.specDosageUnit || 'mg')}</select></div></div>
                <div class="form-group"><label>单位容量（每盒/瓶数量） *</label><div style="display:flex;gap:8px"><input id="ocr-drug-unitcap" type="number" step="1" min="0" value="${this._escAttr(parsed.unitCapacity || parsed.unitCap || '')}" placeholder="如 20" style="flex:2"><select id="ocr-drug-unitcapunit" style="flex:1">${ocrUnitOpts(['片', '粒', '袋', '支', '瓶', '贴'], parsed.unitCapacityUnit || '片')}</select></div></div>
                <div class="form-group"><label>规格文本</label><input id="ocr-drug-spec" value="${this._escAttr(parsed.specification)}" placeholder="如：0.25g/片"></div>
                <div class="form-group"><label>厂商</label><input id="ocr-drug-manufacturer" value="${this._escAttr(parsed.manufacturer)}" placeholder="如：扬子江药业"></div>
                <div class="form-group"><label>数量 *</label><div style="display:flex;gap:8px"><input id="ocr-drug-qty" type="number" step="1" min="1" value="1" style="flex:2"><select id="ocr-drug-qty-unit" style="flex:1"><option value="盒">盒</option><option value="瓶">瓶</option><option value="袋">袋</option><option value="支">支</option><option value="包">包</option><option value="板">板</option></select></div></div>
                <div class="form-group"><label>有效期 *</label><input id="ocr-drug-exp" type="text" readonly onclick="CalendarPicker.attach(this)" placeholder="点击选择日期" style="background:#fff;"></div>
                <div class="form-group"><label>服药人</label><select id="ocr-drug-elder">${this._memberOptions()}</select></div>
                <div class="form-group"><label>备注</label><input id="ocr-drug-note" placeholder="备注信息"></div>
                <button class="btn-primary" onclick="App.saveOcrDrug()">录入药箱</button>
                <button class="btn-outline" style="margin-top:8px;" onclick="App.closeModal()">取消</button>
            `);
            // 识别出的药品名进行数据库匹配：精确则自动填充规格/单位容量/厂商等并置灰，不精确则显示红色提示与相似项
            if (parsed.name) DrugSuggest.matchAndFill(document.getElementById('ocr-drug-name'), parsed.name, { specDosage: 'ocr-drug-specdosage', specDosageUnit: 'ocr-drug-specdosageunit', unitCapacity: 'ocr-drug-unitcap', unitCapacityUnit: 'ocr-drug-unitcapunit', specification: 'ocr-drug-spec', manufacturer: 'ocr-drug-manufacturer' });
        }
    },

    // 转义属性/文本，避免 OCR 文本含引号破坏 HTML
    _escAttr(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    },

    // 生成成员下拉选项html（带权限过滤：仅本人或可修改的成员可选，默认值：优先当前查看成员，无权限则默认选自己）
    _memberOptions() {
        const currentUserId = this.state.user?.id;
        const selfMember = this.state.members.find(m => m.relation === 'self' && m.user_id === currentUserId);
        const currentMember = this.state.members.find(m => m.id === this.state.currentMemberId);

        // 过滤：只列能改的成员（自己的档案 / 手动添加的成员 / 对方已授权）
        const allowedMembers = this.state.members.filter(m => this._canModifyMember(m));

        // 决定默认选中：优先当前查看的成员（如果在允许列表里），否则选自己
        let defaultId = selfMember?.id || (allowedMembers[0]?.id);
        if (currentMember && allowedMembers.some(m => m.id === currentMember.id)) {
            defaultId = currentMember.id;
        }

        return allowedMembers.map(m => {
            const isSelf = m.relation === 'self' && m.user_id === currentUserId;
            const label = isSelf ? m.name + '（我）' : m.name;
            return `<option value="${m.id}" ${m.id === defaultId ? 'selected' : ''}>${label}</option>`;
        }).join('');
    },

    // 确认保存时上传 OCR 拍摄的图片到 MinIO，返回 fileIds（失败时提示但不阻断保存）
    async _uploadOcrFiles() {
        if (!App._ocrFiles || !App._ocrFiles.length) return [];
        const filesToUpload = App._ocrFiles;
        App._ocrFiles = null; // 防止重复上传
        try {
            const uploaded = await Api.upload(filesToUpload);
            return (uploaded.files || []).map(f => f.id);
        } catch (err) {
            console.error('上传OCR图片失败:', err.message);
            this.toast('图片上传失败：' + err.message);
            return [];
        }
    },

    async saveOcrRecord() {
        const elderId = document.getElementById('ocr-record-elder')?.value || this.state.currentMemberId;
        // 医院/科室必填
        if (!document.getElementById('ocr-hospital')?.value.trim()) { this.toast('请填写医院'); return; }
        if (!document.getElementById('ocr-department')?.value.trim()) { this.toast('请填写科室'); return; }
        // 保存前校验医院/科室是否存在，不存在提示选择或添加（OCR modal 表单传 true：创建后回表单手动提交）
        if (false === await HospitalSuggest.ensure(document.getElementById('ocr-hospital'), true)) return;
        if (false === await DeptSuggest.ensure(document.getElementById('ocr-department'), true)) return;
        try {
            const fileIds = await this._uploadOcrFiles();
            const type = document.getElementById('ocr-record-type')?.value || '病历';
            const visitDate = document.getElementById('ocr-record-date')?.value || _todayLocal();
            // 非病历类型且未手动选择关联病历时，按 就诊日期+医院+科室 自动匹配已存在的病历并关联
            let relatedId = document.getElementById('ocr-record-related')?.value || '';
            if (type !== '病历' && !relatedId) {
                const matchId = await this._findMatchingRecord(
                    elderId, visitDate,
                    document.getElementById('ocr-hospital')?.value,
                    document.getElementById('ocr-department')?.value,
                    document.getElementById('ocr-doctor')?.value
                );
                if (matchId) {
                    relatedId = matchId;
                    this.toast('已自动关联到已有病历');
                } else {
                    relatedId = await this._ensureRelatedRecord('', {
                        elderId,
                        visitDate,
                        hospital: document.getElementById('ocr-hospital')?.value,
                        department: document.getElementById('ocr-department')?.value,
                        doctor: document.getElementById('ocr-doctor')?.value,
                    });
                }
            }
            await Api.records.add({
                elderId,
                type,
                visitDate,
                diagnosis: document.getElementById('ocr-diagnosis').value,
                hospital: document.getElementById('ocr-hospital').value,
                department: document.getElementById('ocr-department').value,
                chiefComplaint: document.getElementById('ocr-complaint')?.value || '',
                findings: document.getElementById('ocr-findings')?.value || '',
                conclusion: document.getElementById('ocr-conclusion')?.value || '',
                orders: document.getElementById('ocr-orders')?.value || '',
                doctor: document.getElementById('ocr-doctor')?.value || '',
                metrics: App._ocrMetrics || [],
                confidence: App._ocrConfidence || 0.9,
                relatedRecordId: relatedId || undefined,
                fileIds,
                ocrText: document.getElementById('ocrRawText')?.value || undefined,
            });
            FormDraft.clear(document.getElementById('modalContent'));
            this.closeModal();
            this.toast('保存成功');
            if (this.state.currentPage === 'records' || this.state.currentPage === 'home') this.switchPage(this.state.currentPage);
        } catch (err) { this.toast(err.message); }
    },

    // 将频次文本（每日X次/qd/bid/tid）映射为 { frequency:number, times:[...] }
    _freqTextToCount(text) {
        const t = (text || '').trim();
        let n = 1;
        const slashM = t.match(/(\d)\s*\/\s*日/);
        if (slashM) n = parseInt(slashM[1]);
        else if (/每日3次|每天3次|tid/i.test(t)) n = 3;
        else if (/每日2次|每天2次|bid/i.test(t)) n = 2;
        else if (/每日4次|每天4次|qid/i.test(t)) n = 4;
        else if (/每晚|qn/i.test(t)) n = 1;
        const slots = ['08:00', '12:00', '18:00', '21:00'];
        return { frequency: n, times: slots.slice(0, n) };
    },

    // 加载某成员的病历列表，填充到关联病历选择器（input+hidden 形式）
    async _loadRelatedRecords(elderId, hiddenId) {
        if (!elderId) return;
        const textId = hiddenId + 'Text';
        const textEl = document.getElementById(textId);
        const hiddenEl = document.getElementById(hiddenId);
        if (!textEl || !hiddenEl) return;
        textEl.dataset.elderId = elderId;
        textEl.value = '无匹配，同步创建';
        hiddenEl.value = '';
        // PageAddRecord 关联病历切换成员时，解锁之前被锁定的字段
        if (hiddenId === 'recordRelated' && typeof PageAddRecord !== 'undefined' && PageAddRecord.onRelatedChange) {
            PageAddRecord.onRelatedChange('');
        }
    },
    // 自动匹配「关联病历」并回填 hidden + 显示文本。返回匹配到的病历ID，无匹配返回 ''
    // ids: { elderId|dateId|hospId|deptId|doctorId|hiddenId }，文本输入框固定为 hiddenId + 'Text'
    async _autoMatchRelated(ids) {
        const val = (id) => (document.getElementById(id) || {}).value || '';
        const hiddenEl = document.getElementById(ids.hiddenId);
        const textEl = document.getElementById(ids.hiddenId + 'Text');
        if (!hiddenEl || !textEl) return '';
        const matchId = await this._findMatchingRecord(
            val(ids.elderId), val(ids.dateId), val(ids.hospId), val(ids.deptId), val(ids.doctorId)
        );
        if (!matchId) return '';
        hiddenEl.value = matchId;
        let label = '';
        try {
            const res = await Api.records.get(matchId);
            const rec = res.record || {};
            label = [rec.visitDate, rec.hospital, rec.department, rec.doctor]
                .filter(p => p && String(p).trim()).join(' | ');
        } catch (e) { /* 取详情失败也不影响关联本身，退化成只显示已关联 */ }
        textEl.value = label || '已关联';
        return matchId;
    },
    // 切换关联成员：先清空（否则会残留上一个成员的病历ID），再按新成员重新自动匹配
    _onOcrElderChange(sel, kind) {
        const ids = OCR_RELATED_IDS[kind];
        if (!ids) return;
        this._loadRelatedRecords(sel.value, ids.hiddenId);
        this._autoMatchRelated(ids);
    },

    // 通用确认对话框（返回 Promise<'link'|'new'|'cancel'>）
    // options: { htmlContent: true } 表示 message 为 HTML 内容
    // 注意：勿删除——PageRecordEdit / PageAddRecord 的 onRelatedChange 用它做“字段差异是否覆盖”确认
    _confirmDialog(message, options = {}) {
        return new Promise(resolve => {
            const isHtml = options.htmlContent === true;
            const overlay = document.createElement('div');
            overlay.style.cssText = 'position:fixed;inset:0;z-index:10001;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;';
            const msgHtml = isHtml ? message : message.replace(/\n/g, '<br>');
            const containerStyle = isHtml
                ? 'background:#fff;border-radius:12px;padding:20px;max-width:420px;width:92%;'
                : 'background:#fff;border-radius:12px;padding:24px;max-width:320px;width:90%;';
            overlay.innerHTML = `
                <div style="${containerStyle}">
                    <div style="font-size:16px;font-weight:600;margin-bottom:16px;color:#ea7e2c;text-align:center;"><i class="fas fa-exclamation-triangle"></i> 提示</div>
                    <div style="font-size:14px;color:#333;margin-bottom:20px;line-height:1.6;">${msgHtml}</div>
                    <div style="display:flex;gap:10px;">
                        <button id="confirmNew" style="flex:1;padding:10px;border:1px solid #ddd;border-radius:8px;background:#fff;cursor:pointer;font-size:14px;">否，新建</button>
                        <button id="confirmLink" style="flex:1;padding:10px;border:1.5px solid #2563EB;border-radius:8px;background:transparent;color:#2563EB;cursor:pointer;font-size:14px;">是，关联</button>
                    </div>
                </div>`;
            document.body.appendChild(overlay);
            const cleanup = (result) => { overlay.remove(); resolve(result); };
            overlay.querySelector('#confirmLink').onclick = () => cleanup('link');
            overlay.querySelector('#confirmNew').onclick = () => cleanup('new');
            overlay.onclick = (e) => { if (e.target === overlay) cleanup('cancel'); };
        });
    },

    // 保存前查找是否已存在相同 就诊日期+医院+科室+医生 的病历，存在则返回其ID（用于自动关联）
    // 匹配字段：就诊日期(visitDate)、医院(hospital)、科室(department)、医生(doctor)，四者一致即视为同一就诊。
    // 医院名允许“同院不同写法”（如“中国人民解放军总医院第八医学中心”与“解放军总医院第八医学中心”，
    // 或医院库中的简称 abbreviation / 别名 alias），经归一后再比较。
    async _findMatchingRecord(elderId, visitDate, hospital, department, doctor) {
        // 就诊日期 + 科室 是必要条件；医院 / 医生允许缺失（缺失则不参与该项比较），
        // 避免 OCR 少解析出一个字段就导致整个自动关联静默失效
        if (!elderId || !visitDate || !department) return null;
        try {
            const res = await Api.records.getAll(elderId);
            const records = (res.records || []).filter(r => r.type === '病历');
            // 先用 就诊日期+科室(+医生) 缩小候选，再逐个做医院名判断，避免逐条去查医院库
            const candidates = filterRecordCandidates(records, visitDate, department, doctor);
            console.log('[auto-link] 传入:', { visitDate, hospital, department, doctor },
                '| 候选病历:', candidates.length, '条');
            if (candidates.length === 0) return null;
            // 1) 医院名一致（含医院库登记的 简称 abbreviation / 别名 alias 归一）
            if (hospital) {
                for (const r of candidates) {
                    if (await this._isSameHospital(r.hospital, hospital)) {
                        console.log('[auto-link] 医院名归一命中 ->', r.id, '| 库内医院:', r.hospital);
                        return r.id;
                    }
                }
            }
            // 2) 兜底：候选唯一时按 就诊日期+科室(+医生) 关联 —— 基本可唯一确定同一次就诊。
            //    医院名不同多是 OCR 名称与库内名称的写法差异（如「中国人民解放军总医院第八医学中心」
            //    与「中国人民解放军第309医院」本是一家；若医院库 alias 已登记，会先在第 1 步命中）。
            if (candidates.length === 1) {
                console.log('[auto-link] 唯一候选兜底关联 ->', candidates[0].id, '| 库内医院:', candidates[0].hospital);
                return candidates[0].id;
            }
            return null;
        } catch (e) {
            console.log('[auto-link] 匹配过程异常:', e && e.message);
            return null;
        }
    },

    // 判断两个医院名是否指同一家医院：完全相同、去常见前缀后相同、
    // 或经医院库（name/简称/别名）归一后落到同一条医院记录
    async _isSameHospital(a, b) {
        const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, '').trim();
        const na = clean(a), nb = clean(b);
        if (!na || !nb) return false;
        if (na === nb) return true;
        const strip = (s) => s.replace(/^中国人民/, '').replace(/^中国/, '');
        if (strip(na) === strip(nb)) return true;
        try {
            const [ma, mb] = await Promise.all([Api.hospitals.match(a), Api.hospitals.match(b)]);
            const ida = ma && ma.hospital && ma.hospital.id;
            const idb = mb && mb.hospital && mb.hospital.id;
            if (ida && idb && ida === idb) return true;
            // 一方能归一到某条医院记录时，看另一方的写法是否等于该记录的 名称/简称/别名
            const matchesRecord = (hosp, other) => {
                if (!hosp) return false;
                const cands = [hosp.name, hosp.abbreviation, hosp.alias]
                    .filter(Boolean)
                    .flatMap(x => String(x).split(/[\/、,，|]/))
                    .map(clean)
                    .filter(Boolean);
                return cands.some(c => c === other || strip(c) === strip(other));
            };
            if (matchesRecord(ma && ma.hospital, nb)) return true;
            if (matchesRecord(mb && mb.hospital, na)) return true;
        } catch (e) { /* 医院库查询异常时，回退到下面的字符串包含判断 */ }
        // 兜底：一方是另一方的子串（且名称都足够长），覆盖“中国人民…”与“…”这类写法差异
        if (na.length >= 8 && nb.length >= 8 && (na.includes(nb) || nb.includes(na))) return true;
        return false;
    },

    // 保存处方/报告时，若未选择关联病历则自动创建一条病历记录并返回其ID；已选择则原样返回
    async _ensureRelatedRecord(relatedId, data) {
        if (relatedId) return relatedId;
        try {
            const resp = await Api.records.add({
                elderId: data.elderId,
                type: '病历',
                visitDate: data.visitDate || _todayLocal(),
                hospital: data.hospital || undefined,
                department: data.department || undefined,
                diagnosis: data.diagnosis || undefined,
                doctor: data.doctor || undefined,
            });
            this.toast('未选择病历，已自动创建一条病历记录并关联');
            return resp.record?.id || null;
        } catch (e) {
            console.error('[自动创建病历] 失败:', e);
            return null;
        }
    },

    async saveOcrMeds() {
        if (this._ocrMedsSaving) { App.toast('正在保存，请稍候…'); return; }
        this._ocrMedsSaving = true;
        // 校验必须放在 try 内：早退时 finally 才会解锁 _ocrMedsSaving。
        // 否则一次校验失败就让按钮永久卡在「正在保存，请稍候…」（点不动、不退出、也不报错）
        try {
            // 医院/科室必填
            if (!document.getElementById('ocr-med-hospital')?.value.trim()) { this.toast('请填写医院'); return; }
            if (!document.getElementById('ocr-med-dept')?.value.trim()) { this.toast('请填写科室'); return; }
            // 保存前校验医院/科室是否存在，不存在提示选择或添加（OCR modal 表单传 true：创建后回表单手动提交）
            if (false === await HospitalSuggest.ensure(document.getElementById('ocr-med-hospital'), true)) return;
            if (false === await DeptSuggest.ensure(document.getElementById('ocr-med-dept'), true)) return;
            // 保存前校验每个药品是否存在，不存在提示选择或新建（与医院逻辑一致）
            const _preMedCount = App._ocrMeds ? App._ocrMeds.length : 0;
            // 必填字段（除生产厂家、有效期、备注外）
            const _reqFields = [['SpecDosage','规格'],['UnitCap','单位容量'],['Qty','数量'],['DoseAmount','每次剂量'],['Freq','每日次数']];
            const medsToSave = [];
            for (let i = 0; i < _preMedCount; i++) {
                const _p = `ocrMed${i}`;
                const _nameEl = document.getElementById(`${_p}Name`);
                if (!_nameEl || !_nameEl.value.trim()) continue;
                const _name = _nameEl.value.trim();
                // 校验必填数值/文本字段（disabled 锁定的字段必有值，跳过）
                for (const [suffix, label] of _reqFields) {
                    const el = document.getElementById(`${_p}${suffix}`);
                    if (el && !el.disabled && !String(el.value).trim()) {
                        this.toast(`请填写药品“${_name}”的${label}`);
                        return;
                    }
                }
                // 校验服用时间段至少一个
                const _times = MedTimesUI.getTimes(_p);
                if (!_times || _times.length === 0) {
                    this.toast(`请选择药品“${_name}”的服用时间段`);
                    return;
                }
                if (false === await DrugSuggest.ensure(_nameEl, true)) return;
                console.log(`[saveOcrMeds] 药品${i} ensure通过`);
                // 有效期非必填（表单 label 无 *），空值时后端按 NULL 入库，不校验
                const expiryDate = document.getElementById(`${_p}Expiry`)?.value || '';
                medsToSave.push({
                    prefix: _p,
                    name: _name,
                    drugCode: (document.getElementById(`${_p}Code`) || {}).value || '',
                    specDosageVal: document.getElementById(`${_p}SpecDosage`).value,
                    specDosageUnit: document.getElementById(`${_p}SpecDosageUnit`).value,
                    unitCapVal: document.getElementById(`${_p}UnitCap`)?.value,
                    unitCapacityUnit: document.getElementById(`${_p}UnitCapUnit`)?.value || '',
                    manufacturer: document.getElementById(`${_p}Manu`)?.value || '',
                    doseAmountVal: document.getElementById(`${_p}DoseAmount`).value,
                    doseUnit: document.getElementById(`${_p}DoseUnit`).value,
                    quantity: parseInt(document.getElementById(`${_p}Qty`).value) || 1,
                    quantityUnit: document.getElementById(`${_p}QtyUnit`)?.value || '',
                    frequency: parseInt(document.getElementById(`${_p}Freq`).value) || 1,
                    times: _times,
                    startDate: document.getElementById(`${_p}Start`).value || _todayLocal(),
                    note: document.getElementById(`${_p}Note`)?.value || '',
                    expiryDate: expiryDate || undefined,
                });
            }
            // 必须至少有一个药品
            if (medsToSave.length === 0) { this.toast('请至少添加一个药品'); return; }
            App.toast('保存中…');
            const fileIds = await this._uploadOcrFiles();
            const elderId = document.getElementById('ocr-med-elder')?.value || this.state.currentMemberId;

            // 1. 创建处方记录（type='药方'），就诊日期用于自动匹配关联病历
            const visitDate = document.getElementById('ocr-med-visitdate')?.value || _todayLocal();
            const existingRelated = document.getElementById('ocr-med-related')?.value || '';
            // 若未手动选择关联病历，按 就诊日期+医院+科室 自动匹配已存在的病历并关联
            let relatedId = existingRelated;
            if (!existingRelated) {
                const matchId = await this._findMatchingRecord(
                    elderId, visitDate,
                    document.getElementById('ocr-med-hospital')?.value,
                    document.getElementById('ocr-med-dept')?.value,
                    document.getElementById('ocr-med-doctor')?.value
                );
                if (matchId) {
                    relatedId = matchId;
                    this.toast('已自动关联到已有病历');
                } else {
                    relatedId = await this._ensureRelatedRecord('', {
                        elderId,
                        visitDate,
                        hospital: document.getElementById('ocr-med-hospital')?.value,
                        department: document.getElementById('ocr-med-dept')?.value,
                        diagnosis: document.getElementById('ocr-med-diagnosis')?.value,
                        doctor: document.getElementById('ocr-med-doctor')?.value,
                    });
                }
            } else {
                relatedId = await this._ensureRelatedRecord(relatedId, {
                    elderId,
                    visitDate,
                    hospital: document.getElementById('ocr-med-hospital')?.value,
                    department: document.getElementById('ocr-med-dept')?.value,
                    diagnosis: document.getElementById('ocr-med-diagnosis')?.value,
                    doctor: document.getElementById('ocr-med-doctor')?.value,
                });
            }
            const recResp = await Api.records.add({
                elderId,
                type: '药方',
                visitDate,
                hospital: document.getElementById('ocr-med-hospital')?.value || undefined,
                department: document.getElementById('ocr-med-dept')?.value || undefined,
                diagnosis: document.getElementById('ocr-med-diagnosis')?.value || undefined,
                doctor: document.getElementById('ocr-med-doctor')?.value || undefined,
                relatedRecordId: relatedId || undefined,
                fileIds: fileIds.length > 0 ? fileIds : undefined,
                ocrText: document.getElementById('ocrRawText')?.value || undefined,
            });
            const prescriptionId = recResp.record.id;

            // 2. 创建用药明细，关联到处方记录
            for (const m of medsToSave) {
                await Api.medications.add({
                    elderId,
                    name: m.name,
                    drugCode: m.drugCode || undefined,
                    specDosage: m.specDosageVal ? parseFloat(m.specDosageVal) : undefined,
                    specDosageUnit: m.specDosageUnit,
                    unitCapacity: m.unitCapVal ? parseInt(m.unitCapVal, 10) : undefined,
                    unitCapacityUnit: m.unitCapacityUnit || undefined,
                    manufacturer: m.manufacturer || undefined,
                    dose: m.doseAmountVal ? `${m.doseAmountVal}${m.doseUnit}` : undefined,
                    doseAmount: m.doseAmountVal ? parseFloat(m.doseAmountVal) : undefined,
                    doseUnit: m.doseUnit,
                    quantity: m.quantity,
                    quantityUnit: m.quantityUnit,
                    frequency: m.frequency,
                    times: m.times,
                    startDate: m.startDate,
                    note: m.note,
                    expiryDate: m.expiryDate,
                    status: 'active',
                    sourcePrescriptionId: prescriptionId,
                });
            }
            FormDraft.clear(document.getElementById('modalContent'));
            this.closeModal();
            this.toast(`处方已保存（${medsToSave.length} 个药品）`);
            if (this.state.currentPage === 'home') this.switchPage('home');
        } catch (err) { this.toast(err.message); }
        finally { this._ocrMedsSaving = false; }
    },

    async saveOcrDrug() {
        if (this._ocrDrugSaving) { App.toast('正在保存，请稍候…'); return; }
        this._ocrDrugSaving = true;
        App.toast('保存中…');
        clearTimeout(this._ocrDrugUnlock); this._ocrDrugUnlock = setTimeout(() => { this._ocrDrugSaving = false; }, 15000);
        try {
            // 必填：药品名称/规格/单位容量/数量/有效期（除厂商、备注、图片外）
            if (!document.getElementById('ocr-drug-name').value.trim()) { this.toast('请输入药品名称'); return; }
            if (!document.getElementById('ocr-drug-specdosage').value.trim()) { this.toast('请填写规格'); return; }
            if (!document.getElementById('ocr-drug-unitcap').value.trim()) { this.toast('请填写单位容量'); return; }
            if (!document.getElementById('ocr-drug-qty').value.trim()) { this.toast('请填写数量'); return; }
            if (!document.getElementById('ocr-drug-exp').value.trim()) { this.toast('请填写有效期'); return; }
            // 保存前校验药品是否存在，不存在提示选择或新建（与医院逻辑一致）
            if (false === await DrugSuggest.ensure(document.getElementById('ocr-drug-name'), true)) return;
            console.log('[saveOcrDrug] ensure通过, 准备保存到药箱, drugCode=', (document.getElementById('drugCodeHidden') || {}).value);
            const fileIds = await this._uploadOcrFiles();
            const specDosageVal = document.getElementById('ocr-drug-specdosage')?.value;
            const unitCapVal = document.getElementById('ocr-drug-unitcap')?.value;
            await Api.drugs.add({
                elderId: document.getElementById('ocr-drug-elder')?.value || this.state.currentMemberId,
                name: document.getElementById('ocr-drug-name').value,
                drugCode: (document.getElementById('drugCodeHidden') || {}).value || undefined,
                specDosage: specDosageVal ? parseFloat(specDosageVal) : undefined,
                specDosageUnit: specDosageVal ? document.getElementById('ocr-drug-specdosageunit').value : undefined,
                unitCapacity: unitCapVal ? parseInt(unitCapVal, 10) : undefined,
                unitCapacityUnit: document.getElementById('ocr-drug-unitcapunit')?.value || undefined,
                specification: document.getElementById('ocr-drug-spec').value,
                manufacturer: document.getElementById('ocr-drug-manufacturer')?.value || '',
                quantity: parseInt(document.getElementById('ocr-drug-qty').value) || 1,
                quantityUnit: document.getElementById('ocr-drug-qty-unit')?.value || undefined,
                expiryDate: document.getElementById('ocr-drug-exp').value,
                note: document.getElementById('ocr-drug-note')?.value || '',
                fileIds,
            });
            FormDraft.clear(document.getElementById('modalContent'));
            this.closeModal();
            this.toast('药品已录入药箱');
            if (this.state.currentPage === 'pharmacy') this.switchPage('pharmacy');
        } catch (err) { this.toast(err.message); }
    },

    // 右上角头像点击：查看自己时进入"我的"页面；查看他人时显示该成员的基本档案信息
    onAvatarClick() {
        const current = this.getCurrentMember();
        const isSelf = current && current.relation === 'self' && current.user_id === this.state.user?.id;
        if (isSelf) {
            this.switchPage('profile');
        } else if (current) {
            this.switchPage('elderDetail');
        } else {
            this.switchPage('profile');
        }
    },

    // 页面键 → 中文名（用于留言功能中"当前页面"字段）
    _pageLabels: {
        home: '首页', records: '病历', pharmacy: '药箱', profile: '我的',
        family: '家庭组管理', joinFamily: '加入家庭组', messages: '消息中心',
        addMed: '添加用药安排', addRecord: '添加记录', addDrug: '添加药品',
        recordDetail: '记录详情', elderDetail: '成员详情',
        drugInfo: '药品说明书', drugDetail: '药品详情',
        profileEdit: '个人信息编辑', medEdit: '编辑用药安排', medHistory: '用药历史',
        chronicMeds: '长期用药设置', feedback: '留言反馈', feedbackList: '留言列表', feedbackDetail: '留言详情'
    },
    getPageLabel(pageKey) {
        return this._pageLabels && this._pageLabels[pageKey] ? this._pageLabels[pageKey] : (pageKey || '');
    },
    // 兼容旧调用（消息中心已隐藏）
    openMessages() { this.switchPage('messages'); },
    // 打开留言页：先记录用户当时所在的页面，再跳转
    openFeedback() {
        this._feedbackFromPage = {
            key: this.state.page || '',
            name: this.getPageLabel(this.state.page)
        };
        this.switchPage('feedback');
    },
    // 进入留言详情页：把要查看的 id 先存入 PageFeedbackDetail，再切换页面
    switchFeedbackDetail(id) {
        if (typeof PageFeedbackDetail !== 'undefined') {
            PageFeedbackDetail._id = id;
        }
        this.switchPage('feedbackDetail');
    },

    async doLogin() {
        const phone = document.getElementById('loginPhone').value.trim();
        const password = document.getElementById('loginPassword').value;
        if (!phone || !password) { this.toast('请输入手机号和密码'); return; }
        // 勾了才存；取消勾选则不记住这一个账号（其他已记住的账号不受影响）
        const remember = !!document.getElementById('loginRemember')?.checked;
        if (!remember) RememberCreds.remove(phone);
        await this.loginWith(phone, password, remember);
    },

    // 登录页里点记住的某个账号 → 直接用它登录
    async loginAs(phone) {
        const acc = RememberCreds.get(phone);
        if (!acc || !acc.password) { this.toast('该账号已忘记，请重新输入密码'); return; }
        this.toast('登录中…');
        await this.loginWith(acc.phone, acc.password, true);
    },

    // 登录的公共实现：remember=true 时把该账号并入记住的列表（同一手机可记多个账号）
    async loginWith(phone, password, remember = true) {
        try {
            const data = await Api.auth.login(phone, password);
            if (remember) RememberCreds.save(phone, password, data.user?.name);
            this._applyLogin(data);
            await this.loadData();
            this.switchPage('home');
        } catch (err) { this.toast(err.message); }
    },

    // 登录页里忘记某个记住的账号（列表右侧 ×）：只删这一个，其他账号保留
    forgetAccount(phone) {
        RememberCreds.remove(phone);
        this.switchPage('login');
        this.toast('已忘记该账号');
    },

    // 恢复上次浏览的页面与成员，避免刷新后回到首页 / 自动换成默认成员
    _restoreLastView() {
        const savedMember = localStorage.getItem('fh_lastMember');
        if (savedMember && this.state.members.some(m => m.id === savedMember)) {
            this.state.currentMemberId = savedMember;
        }
        const savedPage = localStorage.getItem('fh_lastPage');
        const validPages = ['home', 'records', 'pharmacy', 'profile', 'messages', 'family', 'chronicMeds', 'feedback', 'feedbackList'];
        // 点击提醒通知会带 #home 打开应用：这次必须回到首页用药计划，不恢复上次停留的页面
        const fromReminder = window.location.hash === '#home';
        const page = (!fromReminder && savedPage && validPages.includes(savedPage)) ? savedPage : 'home';
        if (fromReminder) {
            try { localStorage.removeItem('fh_lastPage'); } catch (e) { /* 隐私模式下忽略 */ }
            try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) { /* ignore */ }
        }
        this.updateHeader();
        this.switchPage(page);
    },

    // 登录成功后的公共收尾：写 token/user、同步内存里的登录态
    _applyLogin(data) {
        localStorage.setItem(TOKEN_KEY, data.token);
        localStorage.setItem(USER_KEY, JSON.stringify(data.user));
        this.state.user = data.user;
        this.state.family = data.family;
        this.state.families = data.families || [];
        if (data.user?.familyId) {
            window.__currentFamilyId = data.user.familyId;
        }
        ReminderBridge.sync();
    },

    // 记住了密码 → 打开 APP 自动登录（不再手点登录）。手机 WebView 里 localStorage
    // 可能被清，登录态丢了也能靠记住的密码自己登回来。
    async autoLogin() {
        if (!RememberCreds.autoLoginAllowed()) return false; // 上次是主动退出 → 让用户自己选账号
        const cred = RememberCreds.getLast();
        if (!cred || !cred.phone || !cred.password) return false;
        this.toast('自动登录中…');
        try {
            const data = await Api.auth.login(cred.phone, cred.password);
            this._applyLogin(data);
            await this.loadData();
            this._restoreLastView();
            return true;
        } catch (err) {
            // 密码改过/网络不通：留在已回填的登录页让用户自己登，不清除记住的密码
            this.toast('自动登录失败：' + err.message);
            return false;
        }
    },

    async doRegister() {
        const name = document.getElementById('regName').value.trim();
        const phone = document.getElementById('regPhone').value.trim();
        const password = document.getElementById('regPassword').value;
        if (!name || !password) { this.toast('请填写姓名和密码'); return; }
        if (password.length < 6) { this.toast('密码至少6位'); return; }
        try {
            const data = await Api.auth.register(name, phone, password);
            localStorage.setItem(TOKEN_KEY, data.token);
            localStorage.setItem(USER_KEY, JSON.stringify(data.user));
            this.state.user = data.user;
            this.state.family = data.family;
            await this.loadData();
            ReminderBridge.sync();
            this.switchPage('home');
        } catch (err) { this.toast(err.message); }
    },

    // 用户主动退出登录（「我的」页按钮）：记住的账号保留，但下次打开不再自动登录，
    // 让用户自己选要用哪个账号 —— 一台手机上可能记住了家里几个人的账号。
    logout() {
        RememberCreds.pauseAutoLogin();
        this._clearSession();
    },

    // 服务端判定登录过期（401）：不是用户主动退出，不清「记住的账号」，也不暂停自动登录
    onSessionExpired() {
        this._clearSession();
    },

    _clearSession() {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        localStorage.removeItem('fh_lastPage');
        localStorage.removeItem('fh_lastMember');
        this.state.user = null;
        this.state.family = null;
        this.state.members = [];
        this.state.currentMemberId = null;
        this.state.pageHistory = [];
        ReminderBridge.stop();
        ReminderBridge.clearSchedule();
        window.__wtaReminderConfig = null;
        this.switchPage('login');
    },

    showRegister() {
        document.getElementById('loginForm').style.display = 'none';
        document.getElementById('registerForm').style.display = 'block';
    },

    showLogin() {
        document.getElementById('registerForm').style.display = 'none';
        document.getElementById('loginForm').style.display = 'block';
    },

    async saveProfile() {
        const selfElder = this.state.members.find(m => m.relation === 'self' && m.user_id === this.state.user?.id);
        if (!selfElder) { this.toast('未找到个人信息'); return; }
        const name = document.getElementById('pe-name')?.value.trim();
        const gender = document.getElementById('pe-gender')?.value;
        const birthDate = document.getElementById('pe-birthDate')?.value || null;
        const bloodType = document.getElementById('pe-blood')?.value || null;
        const allergies = document.getElementById('pe-allergies')?.value.trim() || null;
        const conditions = document.getElementById('pe-conditions')?.value.trim() || null;
        if (!name) { this.toast('姓名不能为空'); return; }
        if (!gender || gender === '未知') { this.toast('请选择性别'); return; }
        if (!birthDate) { this.toast('请选择出生日期'); return; }
        try {
            await Api.elders.update(selfElder.id, { name, gender, birthDate, bloodType, allergies, conditions });
            if (name !== this.state.user.name) {
                await Api.auth.updateProfile({ name });
            }
            await this.loadData();
            this.toast('个人信息已保存');
            this.goBack();
        } catch (err) { this.toast(err.message); }
    },

    async toggleMedTaken(btn) {
        if (btn.classList.contains('taken')) {
            btn.classList.remove('taken');
            btn.textContent = '待服';
        } else {
            btn.classList.add('taken');
            btn.innerHTML = '✓ 已服';
            const elderId = this.state.currentMemberId;
            try {
                const medsRes = await Api.medications.getAll(elderId, true);
                const meds = medsRes.medications || [];
                if (meds.length > 0) {
                    await Api.medications.log(meds[0].id, new Date().toISOString().slice(0, 19).replace('T', ' '), false);
                }
            } catch {}
        }
    },

    async viewRecord(id) {
        this.state.currentRecordId = id;
        this.switchPage('recordDetail');
    },

    viewDrugInfo(name, spec, manufacturer, drugCode) {
        this.state.currentDrugName = name;
        this.state.currentDrugSpec = spec || '';
        this.state.currentDrugManufacturer = manufacturer || '';
        this.state.currentDrugCode = drugCode || '';
        this.switchPage('drugInfo');
    },

    viewDrugDetail(drugId) {
        this.state.currentDrugId = drugId;
        this.switchPage('drugDetail');
    },

    async deleteRecord(id) {
        if (!await App.confirm('确认删除此病历？')) return;
        try { await Api.records.delete(id); this.toast('已删除'); this.goBack(); } catch (err) { this.toast(err.message); }
    },

    async deleteDrug(id) {
        if (!await App.confirm('确认删除此药品？')) return;
        try { await Api.drugs.delete(id); this.toast('已删除'); this.switchPage('pharmacy'); } catch (err) { this.toast(err.message); }
    },

    async saveMed() {
        if (this._saving) { App.toast('正在保存，请稍候…'); return; }
        this._saving = true;
        App.toast('保存中…');
        clearTimeout(this._saveUnlock); this._saveUnlock = setTimeout(() => { this._saving = false; }, 15000);
        const elderId = document.getElementById('medElderId').value;
        const name = document.getElementById('medName').value.trim();
        const drugCode = (document.getElementById('medDrugCode') || {}).value || '';
        if (!name) { this._saving = false; this.toast('请输入药品名称'); return; }
        // 每次剂量/每日次数必填（Issue #36）
        const _doseErr = validateMedDoseAndFreq(document.getElementById('medDoseAmount')?.value, document.getElementById('medFreq')?.value);
        if (_doseErr) { this._saving = false; this.toast(_doseErr); return; }
        // 保存前校验药品是否存在，不存在提示选择或新建（与医院逻辑一致）
        if (false === await DrugSuggest.ensure(document.getElementById('medName'))) return;
        // ensure 可能已回填 drugCode，重新读取
        const finalDrugCode = (document.getElementById('medDrugCode') || {}).value || drugCode;
        try {
            const times = MedTimesUI.getTimes('med');
            const fileIds = ImageUploader.getFileIds('medImages');
            const doseAmountVal = document.getElementById('medDoseAmount').value;
            await Api.medications.add({
                elderId, name, drugCode: finalDrugCode || undefined,
                dose: doseAmountVal ? `${doseAmountVal}${document.getElementById('medDoseUnit').value}` : undefined,
                doseAmount: doseAmountVal ? parseFloat(doseAmountVal) : undefined,
                doseUnit: doseAmountVal ? document.getElementById('medDoseUnit').value : undefined,
                frequency: parseInt(document.getElementById('medFreq').value, 10) || 1,
                times,
                startDate: document.getElementById('medStart').value || _todayLocal(),
                note: document.getElementById('medNote').value,
                status: 'active',
                fileIds: fileIds.length > 0 ? fileIds : undefined,
            });
            FormDraft.clearHere(document.getElementById('medName'));
            ReminderBridge.refreshSchedule();
            this.toast('添加成功');
            this.goBack();
        } catch (err) { this.toast(err.message); }
    },

    async saveRecord() {
        if (this._saving) { App.toast('正在保存，请稍候…'); return; }
        this._saving = true;
        App.toast('保存中…');
        try {
        const elderId = document.getElementById('recordElderId').value;
        const type = document.getElementById('recordType').value;
        const isReport = type === '检查报告';
        const isPrescription = type === '处方';
        // 保存前校验医院/科室是否存在，不存在提示选择或添加
        const hospId = isPrescription ? 'recordMedHospital' : (isReport ? 'recordHospital2' : 'recordHospital');
        const deptId = isPrescription ? 'recordMedDept' : (isReport ? 'recordDept2' : 'recordDept');
        // 医院/科室必填
        if (!document.getElementById(hospId)?.value.trim()) { this.toast('请填写医院'); return; }
        if (!document.getElementById(deptId)?.value.trim()) { this.toast('请填写科室'); return; }
        if (false === await HospitalSuggest.ensure(document.getElementById(hospId))) return;
        if (false === await DeptSuggest.ensure(document.getElementById(deptId))) return;
        const fileIds = ImageUploader.getFileIds('recordImages');

        if (isPrescription) {
            // 保存前校验所有药品区块（名称/有效期/药品库存在性）
            const medBlocks = await PageAddRecord.ensureAllMeds();
            if (!medBlocks) return; // 校验未通过，已提示
            // 收集非空药品区块数据
            const medsToSave = [];
            for (const b of medBlocks) {
                const p = b.prefix;
                const nameEl = document.getElementById(`${p}Name`);
                if (!nameEl || !nameEl.value.trim()) continue; // 跳过空区块
                // ensure 可能已回填 drugCode，重新读取
                const drugCode = (document.getElementById(`${p}Code`) || {}).value || '';
                const specDosageVal = document.getElementById(`${p}SpecDosage`).value;
                const unitCapVal = document.getElementById(`${p}UnitCap`)?.value;
                const doseAmountVal = document.getElementById(`${p}DoseAmount`).value;
                const expiryDate = document.getElementById(`${p}ExpiryDate`).value;
                medsToSave.push({
                    name: nameEl.value.trim(),
                    drugCode,
                    specDosageVal,
                    specDosageUnit: specDosageVal ? document.getElementById(`${p}SpecDosageUnit`).value : undefined,
                    unitCapVal,
                    unitCapacityUnit: document.getElementById(`${p}UnitCapUnit`)?.value || undefined,
                    manufacturer: document.getElementById(`${p}Manu`)?.value || undefined,
                    doseAmountVal,
                    doseUnit: doseAmountVal ? document.getElementById(`${p}DoseUnit`).value : undefined,
                    quantity: parseInt(document.getElementById(`${p}Qty`).value) || 1,
                    quantityUnit: document.getElementById(`${p}QtyUnit`)?.value || undefined,
                    frequency: parseInt(document.getElementById(`${p}Freq`).value) || 1,
                    times: MedTimesUI.getTimes(p),
                    note: document.getElementById(`${p}Note`).value || undefined,
                    expiryDate: expiryDate || undefined,
                    prefix: p,
                });
            }
            if (medsToSave.length === 0) { this.toast('请至少添加一个药品'); return; }
            const visitDate = document.getElementById('recordDate3').value;
            if (!visitDate) { this.toast('请选择就诊日期'); return; }
            const existingRelated = document.getElementById('recordRelated')?.value || '';
            // 若未手动选择关联病历，按 就诊日期+医院+科室 自动匹配已存在的病历并关联
            let relatedId = existingRelated;
            if (!existingRelated) {
                const matchId = await this._findMatchingRecord(
                    elderId, visitDate,
                    document.getElementById('recordMedHospital')?.value,
                    document.getElementById('recordMedDept')?.value,
                    document.getElementById('recordMedDoctor')?.value
                );
                if (matchId) {
                    relatedId = matchId;
                    this.toast('已自动关联到已有病历');
                }
            }
            try {
                // 未选择关联病历则自动创建一条病历记录
                relatedId = await this._ensureRelatedRecord(relatedId, {
                    elderId,
                    visitDate,
                    hospital: document.getElementById('recordMedHospital')?.value,
                    department: document.getElementById('recordMedDept')?.value,
                    diagnosis: document.getElementById('recordMedDiagnosis')?.value,
                    doctor: document.getElementById('recordMedDoctor')?.value,
                });
                // 1. 创建处方记录（type='药方'）
                const recResp = await Api.records.add({
                    elderId,
                    type: '药方',
                    visitDate,
                    hospital: document.getElementById('recordMedHospital')?.value || undefined,
                    department: document.getElementById('recordMedDept')?.value || undefined,
                    diagnosis: document.getElementById('recordMedDiagnosis')?.value || undefined,
                    doctor: document.getElementById('recordMedDoctor')?.value || undefined,
                    relatedRecordId: relatedId || undefined,
                    fileIds: fileIds.length > 0 ? fileIds : undefined,
                });
                const prescriptionId = recResp.record.id;
                // 2. 循环创建用药明细，关联到处方记录
                for (const m of medsToSave) {
                    await Api.medications.add({
                        elderId,
                        name: m.name,
                        drugCode: m.drugCode || undefined,
                        specDosage: m.specDosageVal ? parseFloat(m.specDosageVal) : undefined,
                        specDosageUnit: m.specDosageUnit,
                        unitCapacity: m.unitCapVal ? parseInt(m.unitCapVal, 10) : undefined,
                        unitCapacityUnit: m.unitCapacityUnit,
                        manufacturer: m.manufacturer,
                        dose: m.doseAmountVal ? `${m.doseAmountVal}${m.doseUnit}` : undefined,
                        doseAmount: m.doseAmountVal ? parseFloat(m.doseAmountVal) : undefined,
                        doseUnit: m.doseUnit,
                        quantity: m.quantity,
                        quantityUnit: m.quantityUnit,
                        frequency: m.frequency,
                        times: m.times,
                        startDate: visitDate,
                        note: m.note,
                        expiryDate: m.expiryDate,
                        sourcePrescriptionId: prescriptionId,
                    });
                }
                this.toast(`处方添加成功（${medsToSave.length} 个药品）`);
                this.goBack();
            } catch (err) { this.toast(err.message); }
        } else if (isReport) {
            const examName = document.getElementById('recordExamName').value.trim();
            if (!examName) { this.toast('请输入检查项目'); return; }
            const visitDate = document.getElementById('recordDate2').value || _todayLocal();
            const existingRelated = document.getElementById('recordRelated')?.value || '';
            // 若未手动选择关联病历，按 就诊日期+医院+科室 自动匹配已存在的病历并关联
            let relatedId = existingRelated;
            if (!existingRelated) {
                const matchId = await this._findMatchingRecord(
                    elderId, visitDate,
                    document.getElementById('recordHospital2')?.value,
                    document.getElementById('recordDept2')?.value,
                    document.getElementById('recordDoctor2')?.value
                );
                if (matchId) {
                    relatedId = matchId;
                    this.toast('已自动关联到已有病历');
                }
            }
            try {
                // 未选择关联病历则自动创建一条病历记录
                relatedId = await this._ensureRelatedRecord(relatedId, {
                    elderId,
                    visitDate,
                    hospital: document.getElementById('recordHospital2')?.value,
                    department: document.getElementById('recordDept2')?.value,
                    doctor: document.getElementById('recordDoctor2')?.value,
                });
                await Api.records.add({
                    elderId,
                    type,
                    visitDate,
                    diagnosis: examName,
                    hospital: document.getElementById('recordHospital2').value,
                    department: document.getElementById('recordDept2').value,
                    findings: document.getElementById('recordFindings').value,
                    conclusion: document.getElementById('recordConclusion').value,
                    doctor: document.getElementById('recordDoctor2')?.value,
                    relatedRecordId: relatedId || undefined,
                    fileIds: fileIds.length > 0 ? fileIds : undefined,
                });
                this.toast('报告添加成功');
                this.goBack();
            } catch (err) { this.toast(err.message); }
        } else {
            const diagnosis = document.getElementById('recordDiagnosis').value.trim();
            if (!diagnosis) { this.toast('请输入诊断'); return; }
            try {
                await Api.records.add({
                    elderId,
                    type,
                    visitDate: document.getElementById('recordDate').value || _todayLocal(),
                    diagnosis,
                    hospital: document.getElementById('recordHospital').value,
                    department: document.getElementById('recordDept').value,
                    orders: document.getElementById('recordOrders').value,
                    doctor: document.getElementById('recordDoctor').value,
                    chiefComplaint: document.getElementById('recordComplaint').value,
                    fileIds: fileIds.length > 0 ? fileIds : undefined,
                });
                FormDraft.clearHere(document.getElementById('recordElderId'));
                this.toast('添加成功');
                this.goBack();
            } catch (err) { this.toast(err.message); }
        }
        } finally { this._saving = false; }
    },

    async saveDrug() {
        if (this._saving) { App.toast('正在保存，请稍候…'); return; }
        this._saving = true;
        App.toast('保存中…');
        clearTimeout(this._saveUnlock); this._saveUnlock = setTimeout(() => { this._saving = false; }, 15000);
        const name = document.getElementById('drugName').value.trim();
        const drugCode = (document.getElementById('drugCodeHidden') || {}).value || '';
        const expiryDate = document.getElementById('drugExp').value;
        const elderId = document.getElementById('drugElder')?.value || this.state.currentMemberId;
        if (!elderId) { this.toast('请选择服药人'); return; }
        if (!name) { this.toast('请输入药品名称'); return; }
        if (!expiryDate) { this.toast('请填写有效期'); return; }
        // 必填：规格/单位容量/数量（除生产厂家、备注、图片外）
        if (!document.getElementById('specDosage').value.trim()) { this.toast('请填写规格'); return; }
        if (!document.getElementById('unitCap').value.trim()) { this.toast('请填写单位容量'); return; }
        if (!document.getElementById('drugQty').value.trim()) { this.toast('请填写数量'); return; }
        // 保存前校验药品是否存在，不存在提示选择或新建（与医院逻辑一致）
        if (false === await DrugSuggest.ensure(document.getElementById('drugName'))) return;
        // ensure 可能已回填 drugCode，重新读取
        const finalDrugCode = (document.getElementById('drugCodeHidden') || {}).value || drugCode;
        const specDosageVal = document.getElementById('specDosage').value;
        const unitCapVal = document.getElementById('unitCap').value;
        const fileIds = ImageUploader.getFileIds('drugImages');
        try {
            await Api.drugs.add({
                elderId,
                name,
                drugCode: finalDrugCode || undefined,
                specDosage: specDosageVal ? parseFloat(specDosageVal) : undefined,
                specDosageUnit: document.getElementById('specDosageUnit').value.trim() || undefined,
                unitCapacity: unitCapVal ? parseInt(unitCapVal) : undefined,
                unitCapacityUnit: document.getElementById('unitCapUnit').value.trim() || undefined,
                manufacturer: document.getElementById('drugManu').value.trim() || undefined,
                quantity: parseInt(document.getElementById('drugQty').value) || 1,
                quantityUnit: document.getElementById('drugQtyUnit')?.value || undefined,
                expiryDate: document.getElementById('drugExp').value,
                category: (document.getElementById('drugCategory') || {}).value || undefined,
                note: document.getElementById('drugNote').value,
                fileIds: fileIds.length > 0 ? fileIds : undefined,
            });
            FormDraft.clearHere(document.getElementById('drugName'));
            this.toast('添加成功');
            this.goBack();
        } catch (err) { this.toast(err.message); }
    },

    async joinFamily() {
        const code = document.getElementById('joinCode').value.trim();
        if (!code) { this.toast('请输入邀请码'); return; }
        try {
            const res = await Api.auth.joinFamily(code);
            this.toast('加入成功');
            // 自动切换到新加入的家庭组
            if (res.family && res.family.id) {
                await this.switchFamily(res.family.id);
            } else {
                await this.loadData();
            }
            this.switchPage('home');
        } catch (err) { this.toast(err.message); }
    },

    async createFamily() {
        const name = await App.prompt('创建家庭组', '我的新家庭');
        if (!name) return;
        try {
            const res = await Api.auth.createFamily(name);
            this.toast('创建成功');
            // 自动切换到新创建的家庭组
            if (res.family && res.family.id) {
                await this.switchFamily(res.family.id);
            } else {
                await this.loadData();
            }
            this.switchPage('home');
        } catch (err) { this.toast(err.message); }
    },

    copyInviteCode() {
        const codeEl = document.querySelector('.invite-code-text');
        if (codeEl) {
            navigator.clipboard.writeText(codeEl.textContent).then(() => this.toast('邀请码已复制')).catch(() => this.toast('复制失败'));
        }
    },

    // 删除手动添加的成员（仅家庭管理员）
    // 前端按「硬删除」警告：后端实际是给该成员分配随机账号并整份数据迁走，
    // 但从本家庭角度看这些病历/用药/药箱确实再也拿不回来了，警告按不可逆来措辞。
    async deleteElder(id) {
        const member = this.state.members.find(m => m.id === id);
        if (member && member.relation === 'self' && member.user_id === this.state.user?.id) { this.toast('不能删除自己的档案'); return; }
        if (member && !this._isManualMember(member)) { this.toast('该成员已绑定登录账号，请使用「移出」'); return; }
        const name = member ? member.name : '该成员';
        if (!await App.confirm(
            `确定删除成员「${name}」吗？\n\n此操作将不可逆地销毁该成员全部病历、用药与药箱数据，请谨慎操作。`,
            '删除成员'
        )) return;
        try {
            await Api.elders.delete(id);
            this.toast('已删除');
            await this.loadData();
            if (typeof PageFamily !== 'undefined' && PageFamily.loadMembers) PageFamily.loadMembers();
            this.switchPage('home');
        } catch (err) { this.toast(err.message); }
    },

    async removeMemberFromFamily(id, name) {
        if (!await App.confirm(`确定将成员「${name}」移出家庭组吗？移出后，该成员关联的病历、用药计划及药箱药品将不再对本家庭组显示。`, '移出家庭组')) return;
        try {
            await Api.elders.removeFromFamily(id);
            this.toast('已将该成员移出家庭组');
            await this.loadData();
            if (typeof PageFamily !== 'undefined' && PageFamily.loadMembers) PageFamily.loadMembers();
        } catch (err) { this.toast(err.message || '操作失败'); }
    },

    async toggleMemberAuth(userId, type) {
        try {
            const res = await Api.auth.toggleAuthorize(userId, type);
            this.toast(`${res.authorized ? '已授权' : '已取消'}：${type === 'canModifyHim' ? '可修改您' : '您可修改'}`);
            this.loadMembers?.();
        } catch (err) { this.toast(err.message); }
    },

    async updateFamilyName() {
        const input = document.getElementById('familyNameInput');
        if (!input) return;
        const name = input.value.trim();
        if (!name) { this.toast('请输入家庭组名称'); return; }
        try {
            const res = await Api.auth.updateFamily(name);
            this.state.family = res.family;
            this.updateHeader();
            this.toast('家庭组名称已更新');
        } catch (err) { this.toast(err.message); }
    },

    async editFamilyName(familyId, currentName) {
        // 名称可能含特殊字符，传参时若走 inline onclick 需转义；这里优先从状态里查名字，避免依赖调用方转义
        const fam = (this.state.families || []).find(f => f.id === familyId);
        const name = currentName || (fam && fam.name) || '';
        const newName = await App.prompt('修改家庭组名称', name);
        if (!newName || newName === name) return;
        try {
            // 带上 familyId：管理页可以对「非当前家庭」的家庭组改名，
            // 不传的话后端会改到当前家庭头上（改错对象）
            await Api.auth.updateFamily(newName, familyId);
            if (this.state.family && this.state.family.id === familyId) {
                this.state.family.name = newName;
                this.updateHeader();
            }
            if (fam) fam.name = newName;
            this.toast('名称已更新');
            PageFamily.loadFamilies();
        } catch (err) { this.toast(err.message); }
    },
};
