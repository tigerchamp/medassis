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

### WebToApp 静态配置的边界（重要）

WebToApp 把「编辑通用配置 → APK 导出 → 通知」里的 `pollUrl` / `wsUrl` / Headers / 认证 Token 写进 APK 内的 `app_config.json`，原生通知服务启动时读取，页面 JS 无法修改。也就是说这些字段对一台设备上的所有用户都是**同一个固定值**：

- **不能填用户的登录 JWT**：登录后页面里拿到的 token 是动态签发的，没法回写进已经打包好的 APK；就算硬填一个，7 天后过期，而且所有用户共用同一身份，家庭数据会串。
- 轮询服务不带设备标识；WebSocket 服务会带 `X-Device-Id`（设备 ID，不是用户 ID），默认也不认识本项目的用户体系。

所以原生静态通道只适合「一个 APK = 一个固定身份」的场景（例如单人自用、设备专属推送码），**不适合本项目这种多用户多家庭的应用**。

### 三条可行路径

1. **页面内轮询（已实现，零配置）**：`js/reminders.js` 在登录后用当前登录 token 每分钟拉 `/api/reminders/due`，走 Web Notification polyfill 弹系统通知。只在前台 / 页面存活时生效；开启「特殊设置 → 通知 polyfill」即可。
2. **本地闹钟排程（推荐，按用户动态且后台可触发）**：登录后由页面读取当前用户的用药计划，调用 WebToApp 原生桥 `NativeBridge.scheduleNotification` 把未来的服药时间排成本地通知（tag 用稳定 id 防重复）。不依赖任何静态 token，通知按当前登录用户生成；系统闹钟在进程被回收后仍会触发（OEM 省电策略仍可能延迟）。需在「特殊设置 → 原生桥」打开「定时通知」能力（默认开启），退出登录时用 `cancelNotification(tag)` 清理。卸载 / 更新应用或清除数据后闹钟会丢，页面下次打开时重排即可。
3. **原生静态通道 + 设备绑定（需改造服务端和 APK）**：静态 `wsUrl` 不带 JWT，服务端按 `X-Device-Id` 关联该设备最后登录的用户，页面登录时把设备 ID 与用户绑定。改动较大，留作后续。

### 编辑器配置（仅当使用原生静态通道时）

1. 「编辑通用配置 → APK 导出 → 通知」打开，按导出类型选择轮询或 WebSocket（二选一即可，都填会收到两次）：
   - 轮询：`pollUrl` 填通知接收地址，`pollInterval = 5` 分钟；Header 里填该 APK 固定的推送凭证。
   - WebSocket：`wsUrl` 填通知推送地址；Header 同上，或在地址后加 `?token=<固定推送码>`。
   - 这里的 token 是**打包时固定的推送凭证**，不是某个用户的登录 JWT。两种服务都把收到的 `{ title, body, url }` JSON 直接转成系统通知，无需 `NativeBridge`。
2. 「编辑通用配置 → 特殊设置 → 通知 polyfill」打开，让页面里的 `new Notification()` 也进系统通知栏（页面内轮询需要）。
3. 若希望 App 完全退出后仍能收到，再开启「后台运行 / 自启动」——WebToApp 的通知服务本身是前台服务，但系统省电策略仍可能冻结进程。
