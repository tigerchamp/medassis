# 家庭健康助手

面向家庭的移动端健康管理 Web 应用：**原生前端 SPA + Node/Express 后端 + MySQL + MinIO + 百度 OCR**。

## 📁 目录结构

```
/
├── index.html          前端入口（移动端 SPA）
├── netlify.toml        Netlify 部署配置
├── css/style.css       样式
├── js/
│   ├── app.js          应用主控制器（路由、状态、模态、表单草稿）
│   ├── pages.js        所有页面组件（render + afterRender）
│   ├── api.js          API 服务层（封装 fetch，自动带 JWT）
│   └── storage.js      本地存储兼容层（早期无后端模式遗留）
├── backend/
│   ├── src/
│   │   ├── index.js          Express 入口
│   │   ├── config/           数据库（MySQL 连接池 + 建表/迁移）
│   │   ├── controllers/      业务逻辑
│   │   ├── routes/           路由
│   │   ├── services/         MinIO / OCR / 药品说明书
│   │   ├── utils/            家庭组权限、实体文件、药品库、拼音
│   │   └── mock/             Mock 模式内存数据库
│   ├── test/                 回归测试（node --test）
│   ├── init.sql
│   └── .env                  （不入库，参考 .env.example）
├── MODULES.md          模块功能说明：设计意图 + 易踩坑（改动前必读）
├── TECHNICAL.md        技术文档：结构 / 接口 / 表结构
├── TESTCASES.md        测试用例 + 「改动 → 应跑用例」映射
├── SRS-家庭健康助手.md  原始需求
└── TODO.md             待办
```

## 🚀 启动

### 后端

```bash
cd backend
npm install
cp .env.example .env      # 填 DB_* / JWT / MinIO / 百度 OCR 密钥
npm run dev               # 开发模式（热重载），默认 :3000
```

可选参数：

```bash
node src/index.js --init      # 首次初始化数据库
node src/index.js --mock      # Mock 模式（内存数据库，无需 MySQL）
node src/index.js --rebuild   # 重建数据库（清空数据）
```

### 前端

前端通过 `js/api.js` 里的 `API_BASE` 访问后端。用静态服务器打开即可：

```bash
npx http-server -p 8080       # 然后访问 http://localhost:8080
```

## 🧪 测试

```bash
cd backend
npm test
```

- 用 Node 内置 `node:test`，**零依赖、离线可跑**
- 集成用例需要 MySQL；连不上时**自动 skip**，不会误报失败
- 改动后按 `TESTCASES.md` 的「改动 → 应跑用例映射表」跑相关模块

## 📱 功能

| 模块 | 说明 |
|------|------|
| 成员与家庭组 | 多成员、多家庭组切换、成员间编辑授权 |
| 病历 / 检查报告 / 处方 | 记录 CRUD、关联病历、附件 |
| 拍照 / 粘贴 OCR | 自动判定类型（病历/报告/处方/药品）并解析字段 |
| 用药计划 | 剂量 + 频次 + 服药时间、服药日志、结束/删除、历史归档 |
| 药箱 | 库存按药聚合 + 按服药人拆分、余量消耗、过期预警 |
| 长期用药 | 勾选后驱动首页开药倒计时，并自动联动用药计划 |
| 药品库 | 12.9 万条参考数据，按 名称+规格+容量+厂商 综合匹配 |
| 留言反馈 | Bug / 建议、点赞、评论 |

## ⚠️ 改动须知

**改任何模块前，先读 `MODULES.md` 对应章节**——里面记的是"当初为什么这么设计"
和"改这里会炸什么"。改完同步更新该文档，并跑 `TESTCASES.md` 里对应的用例。

自动化测不到的前端行为（拍照单张限制、下拉刷新手势、表单草稿回填）
需要手工验证，见 `TESTCASES.md` 的 M7 部分。

## 📱 安卓系统用药提醒（WebToApp）

用药计划保存后，后端按服药时间生成提醒；App 内通过 WebToApp 的通知服务弹出**系统通知**，App 退到后台也生效。

### 后端

- `GET /api/reminders/due?lookaheadMinutes=15`：带 JWT 请求，返回未来 15 分钟内应推送的提醒：
  `{ notifications: [{ id, title, body, url }, ...], serverTime }`。
  `id` 由「用药 ID + 日期 + 时间」组成，客户端按 `id` 去重，重复拉取不会重复弹通知。
- 时间按**北京时间**计算；只推送 `reminder=true`、`status=active`、在起止日期内的用药。
- 已发送记录只在**内存**中保留最近一个窗口：后端重启后同一时刻的提醒可能补发一次，客户端去重兜住。

### WebToApp 编辑器配置（打包 APK 时）

1. 「编辑通用配置 → APK 导出 → 通知」打开，按导出类型选择**轮询**或 **WebSocket**（二选一即可，都填会收到两次）：
   - 轮询：`pollUrl = https://你的域名/api/reminders/due?lookaheadMinutes=15`，`pollInterval = 5` 分钟，Header：`Authorization: Bearer <登录 token>`。
   - WebSocket：`wsUrl = wss://你的域名/api/reminders/ws`，Header 同上。
   - 两种服务都会把收到的 `{ title, body, url }` JSON 直接转成系统通知，无需 `NativeBridge` 或其他桥接对象。
2. 「编辑通用配置 → 特殊设置 → 通知 polyfill」打开，让页面里的 `new Notification()` 也进系统通知栏（浏览器兜底通道需要）。
3. 若希望 App 完全退出后仍能收到，再开启「后台运行 / 自启动」——WebToApp 的通知服务本身是前台服务，但系统省电策略仍可能冻结进程。

> 注意：轮询/WebSocket 的鉴权 Header 需要登录 token。WebToApp 的导出配置是静态的，token 登录后才能在页面里拿到；
> 因此实际部署建议二选一：
> - **简单方案（推荐先跑通）**：只开通知 polyfill + 浏览器兜底轮询——页面打开时由 `js/reminders.js` 每分钟拉取一次（App 在前台时生效）。
> - **完整后台方案**：把通知服务地址指向一个带长期有效 token（或专用推送 token）的后端实例，再填进 APK 导出配置。
> 页面登录后会把可用的通知配置写到 `window.__wtaReminderConfig` 供调试读取。

### 登录 token 从哪来、怎么填

这里的 `<登录 token>` 就是登录后后端返回的 JWT（不是 `.env` 里的 `JWT_SECRET`，那个是服务端签名密钥，不能填进 Header）。获取方式：

1. 在 App / 网页里用手机号密码正常登录，登录接口 `POST /api/auth/login` 的响应直接带 `token` 字段；前端已把它存进 `localStorage` 的 `fh_token`，以后请求会自动带上 `Authorization: Bearer <token>`。
2. 调试时要看当前 token：浏览器 DevTools → Application → Local Storage → `fh_token`；或在已登录页面控制台执行 `localStorage.getItem('fh_token')`。页面登录后也可用 `window.__wtaReminderConfig.polling.headers` / `.websocket.headers` 直接读到拼好的鉴权头。
3. 把 token 原样填进 WebToApp 编辑器的 Header 输入框，格式是 `Authorization: Bearer <token>`（Bearer 后一个空格，再粘贴 token 本体，尖括号不要保留）。两种导出类型二选一：
   - 轮询：`pollUrl = https://你的域名/api/reminders/due?lookaheadMinutes=15`，Header 填 `Authorization: Bearer <上面拿到的 token>`。
   - WebSocket：`wsUrl = wss://你的域名/api/reminders/ws`，Header 同上；浏览器原生 WebSocket 不能自定义 Header 时，可在地址后加 `?token=<token>`（服务端同时支持 query token）。

token 由后端用 `JWT_SECRET` 签名、默认 7 天有效（`JWT_EXPIRES_IN` 可调整），过期后要重新登录换新 token；别把它写死进公开仓库或前端代码。
