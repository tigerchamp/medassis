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

const REFILL_REMIND_TIME = '09:00';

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
    scheduleRefreshMs: 10 * 60 * 1000,
    _scheduleTimer: null,
    _listening: false,
    _reconciling: false,
    _reconcileQueued: false,
    _dailyRefillTimer: null,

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

        // 以「本机排过的全部 tag」对账，而不是只看还没到点的那部分。
        // 停药 / 改时间 / 换账号后，旧闹钟可能已过 triggerAt 却仍未触发（系统延迟、
        // 前台服务被冻结）；只取消未来闹钟会把这些漏掉 —— 药停了还在响就是这么来的。
        // 取消一个已经触发过的闹钟是空操作，所以过去的一并取消是安全的。
        const tracked = new Map();
        this._readScheduleTags().forEach(item => {
            if (item && item.tag) tracked.set(item.tag, item.triggerAt || 0);
        });
        const canCancel = typeof native.cancelNotification === 'function';
        tracked.forEach((_triggerAt, tag) => {
            if (desired.has(tag) || !canCancel) return;
            try {
                native.cancelNotification(tag);
                tracked.delete(tag);
            } catch (e) {
                // 取消失败必须留住记录：缓存一旦被覆盖，这个闹钟就再也取消不掉了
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
                    // WebToApp BridgeAlarmReceiver 点击通知时用 deepLink（data）打开指定页面
                    deepLink: ReminderBridge.HOME_URL,
                    data: { url: ReminderBridge.HOME_URL },
                    url: ReminderBridge.HOME_URL,
                })) !== false;
            } catch (e) { /* 桥版本差异，静默跳过 */ }
            if (ok) {
                tracked.set(n.tag, n.triggerAt);
                kept.push({ tag: n.tag, triggerAt: n.triggerAt });
            }
        });
        // 写回的是「本机仍可能存在的闹钟」，包括取消失败的和重排失败仍留在那里的，
        // 下次刷新会重试。绝不能只写 kept —— 一次取消失败就会让旧闹钟永久失联。
        const remaining = [...tracked.entries()].map(([tag, triggerAt]) => ({ tag, triggerAt }));
        this._writeScheduleTags(remaining.slice(-500));
        this._trace('native_schedule_result', {
            requested: plan.length,
            accepted: kept.length,
            cancelAvailable: canCancel,
            remaining: remaining.length,
        });
    },

    /**
     * 按服务端最新计划对账，串行执行：多个入口（登录、用药保存、定时器、回前台、
     * 原生通道补发）可能同时触发，并发跑会互相覆盖 fh_reminder_schedule，
     * 还会让取消/重排失败的记录丢失，造成「有时没通知、有时一堆通知」。
     */
    async reconcileSchedule() {
        if (this._reconciling) { this._reconcileQueued = true; return; }
        this._reconciling = true;
        try {
            do {
                this._reconcileQueued = false;
                await this.refreshSchedule();
            } while (this._reconcileQueued);
        } finally {
            this._reconciling = false;
        }
    },

    /** 退出登录 / 切换用户时取消本机所有由本应用排的闹钟，避免把上一个用户的提醒留给下一个人 */
    clearSchedule() {
        const native = this._native();
        const items = this._readScheduleTags();
        const canCancel = !!(native && typeof native.cancelNotification === 'function');
        let cancelled = 0;
        const remaining = [];
        if (canCancel) {
            items.forEach(item => {
                try { native.cancelNotification(item.tag); cancelled++; }
                catch (e) { remaining.push(item); } // 取消失败留档，下次登录再试
            });
        } else {
            remaining.push(...items);
        }
        this._trace('schedule_cleared', {
            cancelled,
            cancelAvailable: canCancel,
            nativeBridge: !!native,
            remaining: remaining.length,
        });
        this._writeScheduleTags(remaining.slice(-500));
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
        fresh.forEach(n => this._notify(n.title || '用药提醒', n.body || '该吃药了', n.id));
    },

    /** 点击任意提醒通知都回到首页用药计划，不恢复上次停留的页面 */
    HOME_URL: '/#home',

    _notifyOptions(body, tag) {
        const url = ReminderBridge.HOME_URL;
        return {
            body: body,
            tag: tag || 'medassis-reminder',
            data: { url, clickUrl: url, openUrl: url },
            // WebToApp 通知 polyfill 读取 openUrl / url 作为点击跳转目标
            openUrl: url,
            url,
        };
    },

    _notify(title, body, tag) {
        if (typeof window.Notification === 'undefined') return;
        try {
            if (window.Notification.permission === 'granted') {
                new Notification(title, this._notifyOptions(body, tag));
            } else if (typeof window.Notification.requestPermission === 'function') {
                window.Notification.requestPermission().then(result => {
                    // 首次授权后立即发一条；用户拒绝时静默，不反复弹权限框
                    if (result === 'granted') new Notification(title, this._notifyOptions(body, tag));
                }).catch(() => {});
            }
        } catch (e) {
            // WebView / 浏览器对 Notification 的限制各不相同，弹不出来不影响业务
            console.warn('用药提醒通知未发出', e);
        }
    },

    /**
     * 回到前台立刻补一次：due 轮询 + 本地闹钟对账。
     * App 退到后台被系统冻结时 setInterval 不跑，闹钟也可能被挂起，等到用户重新
     * 打开界面才补发 —— 用户看到的「9 点的药 10 点才提醒」就是这么来的。
     */
    _bindVisibility() {
        if (this._listening || typeof document === 'undefined' || !document.addEventListener) return;
        this._listening = true;
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') { this.checkNow(); this._scheduleDailyRefillCheck(); }
            else this._pauseDailyRefillCheck();
        });
    },

    /** 浏览器/网页 WebView 兜底：每天 09:00 过几分钟拉一次 due，补发开药倒计时提醒。
     *  WebToApp 原生 WebSocket/轮询服务会直接收 /api/reminders/due，无需页面参与。 */
    _scheduleDailyRefillCheck() {
        if (this._dailyRefillTimer) clearTimeout(this._dailyRefillTimer);
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        const now = new Date();
        const [hh, mm] = REFILL_REMIND_TIME.split(':').map(Number);
        const target = new Date(now);
        target.setHours(hh, mm + 3, 0, 0);
        if (target <= now) target.setDate(target.getDate() + 1);
        this._dailyRefillTimer = setTimeout(() => {
            this.check();
            this._scheduleDailyRefillCheck();
        }, target.getTime() - now.getTime());
    },

    _pauseDailyRefillCheck() {
        if (this._dailyRefillTimer) clearTimeout(this._dailyRefillTimer);
        this._dailyRefillTimer = null;
    },

    checkNow() {
        this.check();
        if (this._native()) this.reconcileSchedule();
    },

    start() {
        if (this._running) return;
        this._running = true;
        this._bindVisibility();
        this.check();
        this._timer = setInterval(() => this.check(), this.pollIntervalMs);
        this._scheduleDailyRefillCheck();
        // 用药可能在别的设备 / 网页端被停用，本机闹钟不会因此自动更新。
        // 定期按服务端最新计划对账一次，把残留的旧闹钟清掉。纯浏览器没有原生桥，
        // 不必每 10 分钟空跑一次带退避重试的排程。
        this._scheduleTimer = setInterval(() => {
            if (this._native()) this.reconcileSchedule();
        }, this.scheduleRefreshMs);
    },

    stop() {
        if (this._timer) clearInterval(this._timer);
        if (this._scheduleTimer) clearInterval(this._scheduleTimer);
        this._pauseDailyRefillCheck();
        this._timer = null;
        this._scheduleTimer = null;
        this._running = false;
    },

    /** 登录态变化时调用：有 token 就启动浏览器兜底轮询，并（若有原生桥）重排本地闹钟 */
    sync() {
        const token = localStorage.getItem('fh_token');
        window.__wtaReminderConfig = this.buildNativeConfig(token);
        if (!token) { this.stop(); this.clearSchedule(); return; }
        this.start();
        this.reconcileSchedule();
    },
};

window.ReminderBridge = ReminderBridge;
