/**
 * 用药提醒通知桥接（WebToApp 本地闹钟 + 浏览器兜底）
 *
 * WebToApp 能通过 NativeBridge 把服药时间排成 Android 本地通知：闹钟由系统持有，
 * App 退到后台甚至进程被回收后仍可触发，是唯一按当前登录用户动态生成、且不依赖
 * 静态 token 的后台通知方案。能力开关见 README「安卓系统用药提醒」。
 *
 * 页面里仍保留每分钟拉 /api/reminders/due 的兜底轮询，走 Web Notification polyfill：
 * 没有原生桥的浏览器、或用户只开了 polyfill 时也能在前台收到提醒。
 */
'use strict';

const ReminderBridge = {
    storageKey: 'fh_reminder_seen',
    scheduleKey: 'fh_reminder_schedule',
    pollIntervalMs: 60 * 1000,
    scheduleDays: 7,
    lookaheadMinutes: 15,
    _timer: null,
    _running: false,
    _seen: null,
    _nativeRetry: null,
    _nativeRetryCount: 0,
    _lastProbe: null,

    /**
     * 排程探测：同时打进 WebView console 和上报服务端日志（backend/logs/app-*.log）。
     * 服务端日志是已验证可靠的通道，不依赖 WebView console 收集；只报数量 / 布尔 / tag，
     * 不打 token、标题和正文。排查完在 WebView console 执行
     * localStorage.setItem('fh_reminder_debug', 'off') 即关闭，无需重新打包。
     */
    _debugEnabled() {
        try { return localStorage.getItem('fh_reminder_debug') !== 'off'; } catch (e) { return true; }
    },

    _trace(event, meta) {
        if (!this._debugEnabled()) return;
        const payload = meta === undefined ? '' : ' ' + JSON.stringify(meta);
        console.log('[FH-REMINDER-DEBUG] ' + event + payload);
        const token = localStorage.getItem('fh_token');
        if (!token) return;
        // 同一事件 1 秒内只报一次，避免用药变更后连续重排刷屏
        const now = Date.now();
        if (this._lastProbe && this._lastProbe.event === event && now - this._lastProbe.at < 1000) return;
        this._lastProbe = { event, at: now };
        // 服务端只接受白名单字段：数量 / 布尔 / 短错误文本，tag 仅留在 console 里
        const body = { event };
        ['nativeBridge', 'cancelAvailable', 'retry', 'status', 'total', 'future', 'past', 'requested', 'accepted', 'cancelled', 'error'].forEach(key => {
            if (meta && meta[key] !== undefined) body[key] = meta[key];
        });
        try {
            fetch(`${(window.API_BASE || '').replace(/\/+$/, '')}/api/reminders/probe`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                body: JSON.stringify(body),
            }).catch(() => {});
        } catch (e) { /* 上报失败不影响排程主流程 */ }
    },

    _getSeen() {
        if (this._seen) return this._seen;
        let arr = [];
        try { arr = JSON.parse(localStorage.getItem(this.storageKey) || '[]'); } catch (e) { /* ignore */ }
        this._seen = new Set(Array.isArray(arr) ? arr : []);
        return this._seen;
    },

    _remember(ids) {
        const seen = this._getSeen();
        ids.forEach(id => seen.add(id));
        // 只保留最近 500 条，避免 localStorage 无限增长
        const trimmed = [...seen].slice(-500);
        this._seen = new Set(trimmed);
        try { localStorage.setItem(this.storageKey, JSON.stringify(trimmed)); } catch (e) { /* ignore */ }
    },

    _readScheduleTags() {
        let v;
        try { v = JSON.parse(localStorage.getItem(this.scheduleKey) || '[]'); } catch (e) { return []; }
        if (!Array.isArray(v)) return [];
        // 兼容早期纯字符串 tag 的缓存；没有 triggerAt 的项无法判断未来性，保留但不会误取消
        return v.map(item => typeof item === 'string' ? { tag: item, triggerAt: 0 } : item)
            .filter(item => item && item.tag);
    },

    _writeScheduleTags(tags) {
        try { localStorage.setItem(this.scheduleKey, JSON.stringify(tags)); } catch (e) { /* ignore */ }
    },

    /** WebToApp 是否注入了可用的定时通知桥；未开启原生桥/定时通知能力时返回 null */
    _native() {
        const bridge = window.NativeBridge;
        if (!bridge || typeof bridge.scheduleNotification !== 'function') return null;
        return bridge;
    },

    /** 把 WebToApp 导出所需的静态通知配置写到 window 上，仅供调试查看，原生服务不读取 */
    buildNativeConfig(token) {
        const base = (window.API_BASE || '').replace(/\/+$/, '');
        if (!token) return null;
        const authHeader = `Bearer ${token}`;
        return {
            polling: {
                url: `${base}/api/reminders/due?lookaheadMinutes=${this.lookaheadMinutes}`,
                method: 'GET',
                headers: JSON.stringify({ 'Authorization': authHeader }),
                intervalMinutes: 5,
            },
            websocket: {
                url: `${base.replace(/^http/, 'ws')}/api/reminders/ws`,
                headers: JSON.stringify({ 'Authorization': authHeader }),
            },
        };
    },

    /** 登录 / 用药变更后重排本地闹钟：用稳定 tag 覆盖旧闹钟，取消不再需要的（如已删除、已改时间） */
    async refreshSchedule() {
        const token = localStorage.getItem('fh_token');
        if (!token) return;
        const native = this._native();
        if (!native) {
            this._trace('native_bridge_missing', { nativeBridge: false, retry: this._nativeRetryCount });
            // 原生桥可能比页面 JS 晚注入：App 启动时退避重试几次，Web 端自然放弃
            if (this._nativeRetryCount < 5 && typeof window !== 'undefined') {
                this._nativeRetryCount++;
                if (this._nativeRetry) clearTimeout(this._nativeRetry);
                this._nativeRetry = setTimeout(() => this.refreshSchedule(), 1000);
            }
            return;
        }
        this._nativeRetryCount = 0;
        let data;
        try {
            const res = await fetch(`${(window.API_BASE || '').replace(/\/+$/, '')}/api/reminders/schedule?days=${this.scheduleDays}`, {
                headers: { 'Authorization': `Bearer ${token}` },
            });
            if (!res.ok) {
                this._trace('schedule_http_error', { status: res.status });
                return;
            }
            data = await res.json();
        } catch (e) {
            this._trace('schedule_request_error', { error: String((e && e.message) || e).slice(0, 120) });
            return;
        }

        const all = data.notifications || [];
        const now = Date.now();
        const futureItems = all.filter(n => n && n.tag && n.triggerAt > now);
        const pastItems = all.filter(n => n && n.tag && n.triggerAt <= now);
        const plan = futureItems;
        this._trace('schedule_summary', {
            nativeBridge: true,
            total: all.length,
            future: futureItems.length,
            past: pastItems.length,
            tags: futureItems.slice(0, 20).map(n => n.tag),
            firstTriggerAt: futureItems.length ? futureItems[0].triggerAt : null,
        });
        const desired = new Set(plan.map(n => n.tag));
        // 只取消「之前排过、现在不再需要」的未来闹钟。已触发的通知和闹钟共用 tag，
        // 但它的 triggerAt 已过去、不在计划里，留给用户自己清掉，不要在这里误关。
        const previous = this._readScheduleTags().filter(t => t && t.triggerAt > Date.now());
        previous.forEach(item => {
            if (!desired.has(item.tag) && typeof native.cancelNotification === 'function') {
                try { native.cancelNotification(item.tag); } catch (e) { /* ignore */ }
            }
        });

        const kept = [];
        plan.forEach(n => {
            let ok = false;
            try {
                ok = native.scheduleNotification(JSON.stringify({
                    title: n.title || '用药提醒',
                    body: n.body || '该吃药了',
                    triggerAt: n.triggerAt,
                    tag: n.tag,
                })) !== false;
            } catch (e) { /* 桥版本差异，静默跳过 */ }
            if (ok) kept.push({ tag: n.tag, triggerAt: n.triggerAt });
        });
        this._writeScheduleTags(kept);
        this._trace('native_schedule_result', { requested: plan.length, accepted: kept.length, cancelAvailable: typeof native.cancelNotification === 'function' });
    },

    /** 退出登录 / 切换用户时取消本机所有由本应用排的闹钟，避免把上一个用户的提醒留给下一个人 */
    clearSchedule() {
        const native = this._native();
        const items = this._readScheduleTags();
        if (native && typeof native.cancelNotification === 'function') {
            items.forEach(item => {
                try { native.cancelNotification(item.tag); } catch (e) { /* ignore */ }
            });
            this._trace('schedule_cleared', { cancelled: items.length, cancelAvailable: true });
        } else {
            this._trace('schedule_cleared', { cancelled: 0, cancelAvailable: false, nativeBridge: !!native });
        }
        this._writeScheduleTags([]);
    },

    async check() {
        const token = localStorage.getItem('fh_token');
        if (!token) return;
        let data;
        try {
            const res = await fetch(`${(window.API_BASE || '').replace(/\/+$/, '')}/api/reminders/due?lookaheadMinutes=${this.lookaheadMinutes}`, {
                headers: { 'Authorization': `Bearer ${token}` },
            });
            if (!res.ok) return;
            data = await res.json();
        } catch (e) {
            return; // 网络不通时静默跳过，下个周期再试
        }
        const seen = this._getSeen();
        const fresh = (data.notifications || []).filter(n => n && n.id && !seen.has(n.id));
        if (!fresh.length) return;
        this._remember(fresh.map(n => n.id));
        fresh.forEach(n => this._notify(n.title || '用药提醒', n.body || '该吃药了'));
    },

    _notify(title, body) {
        if (typeof window.Notification === 'undefined') return;
        try {
            if (window.Notification.permission === 'granted') {
                new Notification(title, { body, tag: 'medassis-reminder' });
            } else if (typeof window.Notification.requestPermission === 'function') {
                window.Notification.requestPermission().then(result => {
                    // 首次授权后立即发一条；用户拒绝时静默，不反复弹权限框
                    if (result === 'granted') new Notification(title, { body, tag: 'medassis-reminder' });
                }).catch(() => {});
            }
        } catch (e) {
            // WebView / 浏览器对 Notification 的限制各不相同，弹不出来不影响业务
            console.warn('用药提醒通知未发出', e);
        }
    },

    start() {
        if (this._running) return;
        this._running = true;
        this.check();
        this._timer = setInterval(() => this.check(), this.pollIntervalMs);
    },

    stop() {
        if (this._timer) clearInterval(this._timer);
        this._timer = null;
        this._running = false;
    },

    /** 登录态变化时调用：有 token 就启动浏览器兜底轮询，并（若有原生桥）重排本地闹钟 */
    sync() {
        const token = localStorage.getItem('fh_token');
        window.__wtaReminderConfig = this.buildNativeConfig(token);
        if (!token) { this.stop(); this.clearSchedule(); return; }
        this.start();
        this.refreshSchedule();
    },
};

window.ReminderBridge = ReminderBridge;
