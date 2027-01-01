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

用药计划保存后，由后端按北京时间生成服药时间；App 内通过 WebToApp 原生能力弹**系统通知**，退到后台也能触发。

### 后端接口

- `GET /api/reminders/due?lookaheadMinutes=15`：JWT 鉴权，返回未来 15 分钟内应推送的提醒 `{ notifications: [{ id, title, body, url }, ...], serverTime }`。`id` 由「用药 ID + 日期 + 时间」组成，供浏览器兜底轮询按 id 去重。
- `GET /api/reminders/schedule?days=7`：JWT 鉴权，返回未来 N 天（默认 7，最大 30）要排的本地通知 `{ notifications: [{ tag, title, body, triggerAt, time, date, medicationId }], serverTime }`。`triggerAt` 是毫秒级 UTC 时间戳，直接交给 `NativeBridge.scheduleNotification`。
- 两者都按北京时间算，只取 `reminder=true`、`status=active`、在起止日期内的用药，且**只取登录者本人的用药**（按 elder 档案的 `user_id` 归属，手动添加的家庭成员按 `family_id` 归属）。家庭组共享只用于页面查看家人资料，不会把别人的用药排进自己的手机通知。
- **开药倒计时提醒**：首页「开药倒计时」里的药品，在剩余用量 <= 5 天时每天 09:00（北京时间）推送一条「开药提醒」，与服药提醒走同一通道（due / schedule / WebSocket）。药品范围与剩余天数口径与首页一致（当前剩余库存 × 每盒可用天数）；`id`/`tag` 含药品标识与日期，同一药品同一天只提醒一次，补药后余量 > 5 天自动停止。

### 方案一：本地闹钟排程（已实现，推荐）

页面登录后用当前 token 拉 `/api/reminders/schedule?days=7`，把未来 7 天的服药时间（以及剩余 <= 5 天的每日开药提醒）通过 `NativeBridge.scheduleNotification` 排成 Android 本地通知。每条通知都带 `deepLink: '/#home'`（以及 `url` / `clickUrl` / `openUrl`），点通知会回到首页用药安排，不恢复上次停留的页面；页面识别 `#home` 后清掉 `fh_lastPage` 并移除 hash。tag 为稳定 id，重复打开只会覆盖旧闹钟；新增 / 修改 / 结束 / 删除用药、退出登录都会自动重排或取消。闹钟由 Android AlarmManager 持有，App 退到后台甚至进程被回收后仍可触发；不依赖任何静态 token，通知按当前登录用户生成。页面前台期间每 10 分钟还会按最新用药计划对账一次，清掉在别的设备上停用 / 改时间后残留的旧闹钟；取消失败的闹钟会留在本地记录里，下次刷新重试，不会变成永远关不掉的"幽灵提醒"。

编辑器配置：

1. 「特殊设置 → 原生桥」打开 `NativeBridge`，在能力列表勾选「定时通知」（`notificationScheduled`，默认开启）。这一步决定 `NativeBridge.scheduleNotification` 是否可用。
2. 「特殊设置 → 通知 polyfill」可一并打开，让浏览器兜底轮询也进系统通知栏（App 前台时多一层保险）。
3. 系统设置里允许该 App 的通知权限；希望进程被冻结后仍准时触发，再关闭电池优化 / 允许后台运行。Android 12+ 未授予精确闹钟权限时 WebToApp 会退回近似闹钟，可能延迟几分钟。

**「闹钟和提醒」列表里找不到本 App 是正常的，不是你没设对。**
系统设置 → 应用 → 特殊访问权限 → 闹钟和提醒 里只列**在 AndroidManifest 里声明了 `SCHEDULE_EXACT_ALARM` / `USE_EXACT_ALARM` 的 App**，
这个列表由安装包决定，用户在系统里加不进去。该声明属于 WebToApp 导出的 APK 壳，本仓库的页面代码改不到：

- 若列表里没有「家庭健康助手」，说明当前 APK 没声明精确闹钟权限 → 系统退回近似闹钟（`setWindow` / Doze 攒到维护窗口），延迟几分钟到几十分钟都可能，无法在手机上补救。
- 想让本 App 出现在列表里：在 WebToApp 编辑器导出 APK 时打开精确闹钟相关选项（如无此项，需向 WebToApp 反馈或换壳），重新打包后卸载旧版再装新版；装好后列表里才会出现「家庭健康助手」，届时再去打开允许。
- 不重新打包的兜底：把「应用启动管理 → 手动管理」三项（自启动 / 关联启动 / 后台活动）全开，减少被冻结的概率；提醒本身仍可能被系统攒着补发。

卸载 / 更新应用或清除数据后闹钟会丢，页面下次打开时自动重排。

### 方案二：浏览器兜底轮询（前台生效）

`js/reminders.js` 在登录后每分钟拉 `/api/reminders/due`，走 Web Notification polyfill 弹通知。只在页面存活 / App 前台时生效，无需额外原生配置；开启「特殊设置 → 通知 polyfill」即可。

### 后台提醒为什么会被延迟

WebView 被系统冻结时，页面里的 `setInterval` 不跑，`AlarmManager` 也可能被挂起；手机回到前台/用户重新打开界面时才补发 —— 表现就是「9 点的药 10 点才提醒」。所以：

- `visibilitychange` 回到前台时立刻补一次 due 轮询 + 本地闹钟对账，不等下一分钟。
- 要想后台准时触发，必须在系统设置里关掉该 App 的电池优化 / 允许后台运行（见方案一的编辑器配置第 3 条）。
- 关于「换 WebSocket 方案」：服务端已有 `/api/reminders/ws`（`backend/src/services/reminderHub.js`），但 WebToApp 的原生通知 WebSocket 服务是 APK 里的静态配置，无法在运行时把登录 JWT 注入；因此换 WS 并不能绕开 APK 壳的精确闹钟权限 / 省电限制，反而要额外改造服务端与打包方式。当前仍在「本地闹钟 + 前台兜底轮询」上修复去重、补发和对账。

### 方案三：原生静态通道 + 设备绑定（需改造服务端和 APK，留作后续）

静态 `pollUrl` / `wsUrl` 不带登录 JWT（静态配置无法按用户写入），服务端按 `X-Device-Id` 关联该设备最后登录的用户，页面登录时把设备 ID 与用户绑定。改动较大，暂未实现。

### 关于 APK 导出里的静态通知配置（边界）

WebToApp 把「APK 导出 → 通知」里的 `pollUrl` / `wsUrl` / Headers 写进 APK 内的 `app_config.json`，原生通知服务启动时读取，页面 JS 无法修改，对一台设备上的所有用户都是同一个固定值：

- **不能填用户的登录 JWT**：登录 token 是运行时签发的，没法回写进已经打包好的 APK；就算硬填一个，7 天后过期，而且所有人共用同一身份，家庭数据会串。
- 轮询服务不带设备标识；WebSocket 服务会带 `X-Device-Id`（设备 ID，不是用户 ID），默认也不认识本项目的用户体系。
- 静态通道只适合「一个 APK = 一个固定身份」（单人自用、设备专属推送码），不适合本项目多用户多家庭场景。若确实要用，Header / `?token=` 填的是**打包时固定的推送凭证**，不是任何用户的登录 JWT。
- 页面登录后会把对应的动态配置写到 `window.__wtaReminderConfig`，仅用于调试查看，原生服务不会读取，不能当作配置入口。

### 排查：原生闹钟到底排上没有

页面在关键节点（原生桥探测、排程接口结果、闹钟提交数量、清空闹钟）会输出 `[FH-REMINDER-PROBE]` 探测报告。它同时写进 WebView console 和**服务端日志** `backend/logs/app-YYYY-MM-DD.log`，后者不依赖 WebView console 收集，导 `app_log.txt` 看不到时也能查。

在服务端日志里搜 `FH-REMINDER-PROBE`，按 `event` 看：

- `native_bridge_missing`：`nativeBridge=false`，原生桥没注入，本地闹钟从没排上 → 检查编辑器「原生桥」和「定时通知」。
- `schedule_summary`：`total` / `future` / `past` 是接口返回的条数，`future=0` 表示按当前用户没有可排的用药。
- `native_schedule_result`：`requested` 准备排几条、`accepted` 原生桥接受几条；`accepted=0` 就是桥没接住。
- `schedule_http_error` / `schedule_request_error`：`status` 或 `error` 定位接口问题。
- `schedule_cleared`：`cancelled` 是取消的闹钟数；登录过期或退出登录会触发。

探测只报数量和布尔值，不含 JWT、药品名或正文。排查完在 WebView console 执行 `localStorage.setItem('fh_reminder_debug', 'off')` 即同时关掉 console 输出和服务端上报，无需重新打包。

### 排查用的调试日志（临时）

`js/reminders.js` 会在 WebView console 打印 `[FH-REMINDER-DEBUG]` 开头的排程摘要，WebToApp 的日志导出会把 console 写进 `app_log.txt`。日志只含条数、tag 和是否在未来，不含 token 或药品内容。关注三类行：

- `未检测到原生桥`：NativeBridge 未注入或未开「定时通知」能力，本地闹钟不会排。
- `排程返回摘要`：看 `total`（接口返回条数）、`future`（未来可排条数）和 `tags`；`total=0` 说明接口按当前用户没查到可排的用药。
- `本地闹钟提交结果`：`requested` 是准备排的条数，`accepted` 是原生桥接受的条数；两者不一致说明 `scheduleNotification` 调用失败。

排查完在 WebView console 执行 `localStorage.setItem('fh_reminder_debug', 'off')` 即可关闭，无需重新打包；执行 `removeItem('fh_reminder_debug')` 可重新打开。
