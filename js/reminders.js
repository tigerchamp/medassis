/**
 * 用药提醒通知桥接（WebToApp 专用通道 + 浏览器兜底）
 *
 * WebToApp 的通知服务是跑在独立前台服务里的，页面关掉/退到后台也能工作，
 * 所以优先把「拉取地址 + 鉴权头」交给它的 WebSocket / 轮询服务：
 *   - WebSocket：编辑器「通知 → WebSocket」填 wss://…/api/reminders/ws，
 *     Header 里带 Authorization: Bearer <token>；服务收到任意 {title,body,url} JSON 就弹通知。
 *   - 轮询：编辑器「通知 → URL 轮询」填 https://…/api/reminders/due
 *     （每 5 分钟，Header 同上）；接口只返回未来 15 分钟内的提醒，服务按 id 去重。
 * 两个通道都由 WebToApp 自己维持长连接/定时唤醒，不走页面 JS。
 *
 * 浏览器里仍保留一个轻量轮询：打开页面时拉一次，命中则走 Web Notification polyfill
 * （编辑器需开启「通知 polyfill」）；不依赖 WebToApp 的桥接对象名，避免版本漂移。
 */
'use strict';

const ReminderBridge = {
    storageKey: 'fh_reminder_seen',
    pollIntervalMs: 60 * 1000,
    lookaheadMinutes: 15,
    _timer: null,
    _running: false,
    _seen: null,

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

    /**
     * 把 WebToApp 导出所需的通知配置写到 window 上，供编辑器/调试脚本读取；
     * 真正的地址要填进 APK 导出卡片的通知配置里，见 README 的「安卓通知」章节。
     */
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

    /** 登录态变化时调用：有 token 就启动浏览器侧兜底轮询 */
    sync() {
        const token = localStorage.getItem('fh_token');
        window.__wtaReminderConfig = this.buildNativeConfig(token);
        if (token) this.start(); else this.stop();
    },
};

window.ReminderBridge = ReminderBridge;
