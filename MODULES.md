# 模块功能说明

> 这份文档记的是**每个模块的设计意图和易踩坑点**——就是那些时间久了会忘的"当初为什么这么做"。
> 代码怎么写的看源码；这里回答的是"为什么"和"改这里会炸什么"。
>
> **维护约定**
> 1. 改动任何模块前，先读对应章节（设计意图 / 关键约定 / 易踩坑）。
> 2. **新改动若与既有设计冲突：保留原设计，并提示用户确认。**
>    即便认为原设计不合理，也必须等用户同意后再改，不得擅自"优化"。
> 3. 改动后同步更新本文档；并跑 `TESTCASES.md` 里对应的用例。
>
> 用例索引见 `TESTCASES.md`，待办见 `TODO.md`，接口/表结构见 `TECHNICAL.md`。

---

## M0 · 前端框架（`js/app.js` + `js/pages.js`）

**职责**：SPA 路由、页面渲染、全局状态、模态框、表单草稿。

**设计意图**
- 页面是「返回 HTML 字符串的 `render()` + 异步加载数据的 `afterRender()`」，没有框架、没有虚拟 DOM。
  所以**每次 `switchPage` 都会重新拉接口**，列表页天然是最新数据，不需要手动刷新缓存。
- 返回栈 `state.pageHistory` 由 `switchPage` 维护，`goBack()` 弹栈。

**关键约定**
- `switchPage` 渲染后会调 `FormDraft.restore(main)`；`openModal` 渲染后会调 `FormDraft.restore(modalContent)`。
- 页面 id 白名单：`validPages`（`app.js:1637`）——刷新后恢复上次页面时只认这些。新增页面要加进去。

**易踩坑**
- `storage.js` 是早期无后端模式的遗留，现在数据一律走 `api.js`，不要再用它存业务数据。
- **保存类函数的「防重复提交」标志（`_saving` / `_ocrMedsSaving` / `_ocrDrugSaving`）必须由 `finally` 解锁，
  且所有 `return` 都要在 `try` 之内。**
  `saveOcrMeds` 曾把校验写在 `try` 外面：任何一次校验失败都 early return 且永不解锁 →
  之后再点保存永远只提示「正在保存，请稍候…」、不保存也不退出（2026-10-21 修）。
  改这类函数时先确认：校验是否在 `try` 内、有没有 `finally`。
  （`saveOcrDrug` / `saveMed` / `saveDrug` 另有 15 秒 `setTimeout` 兜底解锁，属于历史补丁，不是范例。）
- **前端是静态文件，手机浏览器/微信 webview 会长时间缓存。**
  `index.html` 里 `css/style.css` 与 `js/*.js` 都带 `?v=YYYYMMDD` 版本号，
  **改了前端必须把版本号 +1**，否则用户拿到的还是旧代码（典型症状：反馈"改了没生效"）。
  后端则相反，改动后需要 `pm2 restart medassis`。
- **下拉刷新要先「关掉手势」再谈拦截**（2026-10-26 修「留在本页后转圈卡死」）：
  微信/X5 的「下拉刷新」是 webview 视口级手势，只要视口还能滚动/overscroll 就会触发；
  光靠 `_preventPullToRefresh` 的 touchmove preventDefault + overscroll-behavior 拦不住——
  尤其手指落在 .dialog-select-list 上时它的 touch-action:pan-y 会让 webview 抢先开始下拉手势，
  此时再 preventDefault 已太晚，于是「确认离开 -> 留在本页 -> 转圈动画永久卡死」。
  主防线改成 `_syncPtrLock()` 在浮层打开时把 body 锁成 position:fixed; overflow:hidden
  （`_applyBodyPtrLock`，只作用于窄屏 max-width:440px，桌面预览不受影响），让 webview 没有任何可下拉的滚动链，
  下拉刷新根本不会启动；弹框内部 .dialog-select-list 仍靠自己的 overflow:auto + pan-y 原生滚动。
  touchmove 拦截与 beforeunload 改为兜底，且 `_clearStuckPTR` 增强了重排+微滚动复位。
  改这块逻辑时：新增浮层务必进 `_hasBlockingOverlay` 的白名单，否则不会触发 body 锁定。
- **`_preventPullToRefresh` 的滚动容器链必须包含所有可滚动区域**（2026-10-25 修两处 bug）：
  原生 select 弹层、自研下拉列表 `.dialog-select-list`、弹框 `.dialog-box` 都不在
  `.modal-content`/`#mainContent` 下，若链里没它们，这些浮层内的 `touchmove` 会被误 `preventDefault`
  → 手机上列表/弹框滚不动；且去掉「仅弹框时拦截」的早退后，普通页面也走同一套拦截，
  可避免微信/安卓 webview 的下拉刷新动图在取消后卡住不消失。改手势拦截逻辑时，
  新增浮层要同步加进 `_hasBlockingOverlay` 判断与 scroller 链。
- **表单下拉一律自研 picker，别指望原生 `<select>`**（2026-10-25 用户报「选项层字体太大、圆角小、不协调」）：
  原生 select 点开后是**系统级弹层**，字号/圆角 CSS 完全改不动（select 上写了 font-size:15px 也没用）。
  与「日期一律自研 CalendarPicker」同根。`App._initSelectAdoption()` 用 MutationObserver 监听
  `mainContent`/`modalContent`，自动把新出现的 select 收养成「展示框 + 同名隐藏 input」+ `App.promptSelect` 弹层：
  ① 下游 `getElementById(id).value` 读写透明（隐藏 input 拦截了 `value`/`disabled`，
  `DrugSuggest` 自动填充后的锁定置灰、`FormDraft` 草稿回填都会同步展示框）；
  ② `FormDraft._fields` 只放行 `data-adopted-select` 的隐藏字段进草稿，其余隐藏字段照旧排除；
  ③ 内联 `onchange` 用 `new Function('value', src).call(hiddenInput)` 重放，调用方都只读 `.value`。
  写新表单时照常写 `<select>` 即可被自动收养；手机上看到「特大号字选项层」= 该 select 不在两个容器内（收养没兜住）。
  **注意**：`#dialogSelectList` 的 CSS 默认 `display:none`，显示时必须 `style.display='flex'`，
  不能用 `''`（空串只是清内联样式，会退回类默认值=隐藏）——2026-10-25 因此出过「弹框里一个选项都不显示」的事故。

---

## M0.1 · 附件上传（`ImageUploader`）

**职责**：给病历/药品/用药计划等记录附加图片（最多 9 张）。

**设计意图**
- 附件**只存图，不做 OCR 识别**（后端所有 controller 都没有调用 OCR 服务）。
  需要识别的走 M6 的 `startScan` → `_pickImages`，那里才是单张。

**易踩坑**
- 别把附件和 OCR 入口搞混：`_pickImages`（OCR，单张）vs `ImageUploader`（附件，多张）。
  限单张的约束只对 OCR 生效。

---

## M1 · 用户 / 家庭组 / 成员（`authController` / `elderController` / `utils/familyAccess.js`）

**职责**：登录注册、家庭组、成员档案、跨家庭数据可见性、成员间编辑授权。

**关键概念（最容易混）**
| 概念 | 含义 |
|---|---|
| `user_id` | **登录账号**。谁在操作。 |
| `elder_id` | **家庭成员/服药人**。家庭里每个人（含自己）都有一条 elder 记录。`App.state.currentMemberId` 就是这个。 |
| `family_id` | **家庭组**，数据隔离边界。一个家里可以有多个登录账号。 |

**设计意图**
- 数据隔离用 `familyAccessFilter(familyId, 表前缀)` 生成 SQL 片段，而不是各处手写 WHERE。
- 查看家人资料时**按 `elder_id`（服药人）过滤，不按设置人过滤**——所以 `getChronicMeds` 不按 `user_id` 过滤。

**易踩坑**
- `_canModifyMember()` / `canModifyElder()` 三条分支：自己的 `self` 档案恒可改；**手动添加的成员（`elders.user_id` 为空，一般是老人或小孩）家庭组内人人可改**，
  不走成员间授权；其余绑定账号的成员仍需对方授权（`canModifyHim`）。新增写操作必须走 `canModifyElder()`，并把 `req.familyId` 一起传进去（防止跨家庭放权）。
- 手动添加成员（`POST /api/elders`）是**一条不带注册流程的建档入口**，所以三道校验必须在服务端：
  姓名 `trim` 后非空、同家庭组内不重名（`relation='self'` 不计）、人数上限（`countFamilyMembers` = 注册账号 + 手动成员 ≤ 10）。
  前端 trim / `_addingMember` 防连点只是体验层，挡不住直接调接口。
  这条上限与 `joinFamily` 共用 `countFamilyMembers` + `FAMILY_MEMBER_LIMIT`，**别在两边各写一套口径**——
  只数 `user_families` 的话，手动添加就成了绕开上限的后门（Issue #3）。
- **家庭管理员身份一律看 `user_families.role`**。`GET /api/elders` 额外下发 `amFamilyAdmin`，前端只认这个字段。
  不要拿 `users.role`（全局角色）判断——注册即 `admin`，一个全局管理员加入别人家庭当 `member` 时，
  按钮会显示但点下去必得 403（Issue #3）。
- 只有**手动添加的成员**能「删除」，且仅家庭管理员；绑定了登录账号的成员只能用「移出家庭组」。
  两者分工别搞混：删 = 这个人不再属于这个家；移出 = 只是退出这个家庭组。
- 移除成员是**软解绑**（解除关联 + 数据回退到缺省家庭组），不删任何资料。别改成硬删除。
- 删除成员（`DELETE /api/elders/:id`）虽然前端按**硬删除**警告（「不可逆地销毁该成员全部病历、用药与药箱数据」），
  后端实际做的是「**转注册成员 + 解绑**」：分配随机账号（170 号段手机号 + 随机密码），
  把 `elders` 连同 `records` / `medications` / `drug_inventory` / `chronic_medications` 整体迁到该账号的新家庭组。
  用户侧体感是删干净了，但数据没销毁，管理员误删有救。改这块时两条口径要一起守：
  前端文案不动（用户要的就是这个心理警戒），后端别真删。

### M1.1 · 记住账号密码（多账号，`RememberCreds` / `PageLogin`）

**设计意图**
- 手机上是**安卓 WebView** 打开本应用，用户要的是「装到手机上以后不用每次输密码」。
- **一台手机可能登录多个账号**（家里几个人轮流用），所以存的是**账号列表**不是单个账号：
  `fh_remember` → `{ accounts: [{ phone, password, name, lastAt }], autoLogin }`，`list()[0]` 是最近登录的。
  旧格式 `{ phone, password }` 读的时候自动兼容，不用迁移。
- 凭据**双写**：`localStorage['fh_remember']` + 同名 cookie（有效期 1 年），读取 localStorage 优先、cookie 兜底。
  双写的原因：WebView 若没调用 `setDomStorageEnabled(true)`，localStorage 只活在内存里，**APP 一重启就清空**，
  那样「记住密码」等于没做；cookie 在 WebView 里默认开启且会落盘，所以拿它兜底。
- 勾选「记住密码」才存；**取消勾选只不记这一个账号**（`remove(phone)`），不牵连其他已记住的账号。
- **记住 2 个以上账号时，登录页列出「选择账号登录」**：点某个账号直接用它登录，右侧 × 单独忘记该账号。
- **主动退出登录 ≠ 忘记账号**：`logout()` 只调 `pauseAutoLogin()`（账号全留着），之后打开 APP **不再自动登录**，
  停在登录页让用户自己选账号；等某次手动登录成功（`save()`）才恢复自动登录。
  这是用户明确选的行为：退出多半是为了换号，若重启后又自动登回原账号，等于白退出。
- `autoLogin()`：有记住的账号且上次不是主动退出时，自动登录最近那个；失败（密码改过/断网）就停在已回填的登录页，
  **不清除**记住的密码（网络抖动不该让用户重输）。

**易踩坑**
- **401 过期 ≠ 主动退出**：`api.js` 里 401 走 `App.onSessionExpired()`，不能调 `logout()`，
  否则「服务端判过期」会被当成「用户主动退出」，把自动登录停掉。两处共用 `_clearSession()`。
- `save()` 的 `lastAt` 严格递增（取 `max(现有)+1`）：同一毫秒内连续登录两个账号时 `list()` 排序不会并列，
  「最近登录的」不会飘。
- 密码是**明文**存在 localStorage / cookie 里的，且 cookie 里的密码会随每个请求头带到服务端。
  这是用户明确要求的取舍（个人家庭应用、手机专属）；若要更安全，应改成长效 refresh token，别只做「混淆加密」。
- 顺序：`switchPage('login')` 会走 `FormDraft.restore`，草稿只填空字段，不会覆盖回填的账号密码。
- 改登录页/登录流程后记得 `index.html` 的静态资源版本号 `?v=YYYYMMDD` +1，否则手机拿不到新代码。
- **安卓封装侧必须确认**：`WebSettings.setDomStorageEnabled(true)`（否则登录态 token 也保不住，
  每次开 APP 都得靠自动登录重新换取），以及 `setAcceptCookie(true)`（默认开，别关）。

---

## M2 · 药箱库存（`drugController` / `drug_inventory` 表）

**职责**：药品入库、按人拆分库存、余量消耗、过期状态。

**设计意图**
- `getDrugs` **按 `drug_code`（无 code 时按 name）聚合同名药为一条**，返回总余量 + `byElder` 按人拆分。
  药箱列表看到的是"这一个药"，而不是每一条入库记录。
- 余量口径：`remaining_quantity`，为 NULL 时退回 `quantity`。`autoConsume` 会按用药计划扣减余量。
- 最近有效期只统计**余量 > 0** 的记录，已吃完的旧批次不该占用有效期。
- `status`（valid / expiring_soon / expired）由最近有效期重算，不存死值。

**关键约定**
- `addDrug` 的**合并条件**：`family_id + drug_code + expiry_date + elder_id` 三者全相同才合并数量；
  否则**新建一条库存记录**。买新药时有效期几乎必然不同 → 会新建行。这不是 bug，是设计。

**易踩坑**
- 任何"读库存数量"的地方都要用**聚合口径**，不能只读单条记录。
  `getChronicMeds` 曾经只读 chronic 指向的单条行，导致加药后开药倒计时不涨（已修，见 `_aggregateInventory`）。
- 库存行可能属于**别的家庭组**（历史数据），聚合时用 `familyAccessFilter` 过滤，查不到就兜底用单行值，不要跨家庭取数。
- **日期输入一律用自研 `CalendarPicker`（`js/app.js`），不要用原生 `<input type="date">`。**
  原生控件在手机/微信 webview 里只能逐月翻，改年份极难（用户报过：药品详情改有效期改不动年份）。
  `CalendarPicker` 支持 ‹‹/›› 跳年、点标题切到月份/年份视图，与处方表单一致（2026-10-21 统一）。
- **有效期只在「药箱录入」这条路上是必填**（药盒识别 `saveOcrDrug`、手工添加 `saveDrug`）。
  处方/用药计划表单（OCR 处方弹框、添加记录-处方）的**有效期是非必填**：label 不带 `*`，
  空值后端按 NULL 入库（`_syncToDrugInventory` 里 `if (expiryDate)` 才更新，否则沿用旧有效期）。
- **余量（remaining_quantity）不能大于初始数量（quantity）**：`updateInventoryItem` 用纯函数
  `validateRemainingQuantity` 校验，前端 `PageDrugDetail.saveRow` 也拦一道。余量是「还剩多少」，不可能比当初买的多。
- **首页开药倒计时 `daysLeft = 余量 × 每单位天数（`calcRefillDays`）`，不要再拿「用药起始日至今」去减。**
  `remaining_quantity` 已是当前剩余（autoConsume 按实际消耗递减过），长期药起始日早、daysUsed 远大于库存天数，
  减了之后余量改多大都显示「剩余 0 天」——这是 2026-10-25 修的 bug，别再写回 `daysUsed` 减法。
- **倒计时要能递减，前提是库存余量真的在减**：`PageHome.loadContent` 和 `PagePharmacy.loadContent`
  都要调用 `Api.drugs.autoConsume()`（2026-11 ISSUE #18 补上首页这处）。少了首页这步，用户只在首页看倒计时时
  余量永远不变 → 剩余天数恒定、`今天+天数` 的建议开药日天天往后涨。
- **建议开药日 = `calcRefillDate(today, daysLeft)` = 今天 + 剩余天数（预计耗尽日）**，用本地日期构造，
  不要用 `toISOString()`（UTC 会串日期）。库存正常递减时这个日期稳定指向同一天。
- **`autoConsume` 要把 `remaining_quantity IS NULL` 的历史行纳入扣减**：用 `COALESCE(remaining_quantity, quantity)`，
  否则老库存行（迁移遗留，余量为 NULL）永远进不了消耗计算，倒计时同样恒定。
- **`autoConsume` 扣减后 `last_auto_calc_date` 只前进「实际扣掉整数盒对应的天数」**（`actualConsumed / dailyConsumption`），
  不要直接置 NOW()。每日不足 1 盒的消耗若被丢弃，长期药会几十天才扣一次，倒计时看着像不动。
  别把处方表单的有效期加成必填——2026-10-21 修过一次（当时还会连带把保存按钮卡死，见 M0）。

---

## M3 · 长期用药（`chronic_medications` 表）↔ 用药计划联动

**职责**：用户从药箱勾选长期服用的药品，首页开药倒计时基于它们计算；保存时自动联动用药计划。

**设计意图**
- 表的粒度是 `UNIQUE(user_id, drug_inventory_id)`：**设置人 + 库存条目**。
- `saveChronicMeds` 是**全量覆盖**：`DELETE` 后重新 `INSERT`。所以要先读出旧集合才能做差值。
- **成员档案页（右上角头像 → 成员档案）里有「长期用药」入口**（2026-10-25 加）：同一个页面既能看也能改，
  **权限沿用编辑病历/用药计划那套**：前端 `App._canModifyCurrent()`（自己恒可改、他人需 `canModifyHim` 授权），
  后端 `saveChronicMeds` 里 `canModifyElder(elderId)`。没授权时进页面只能看（复选框禁用、无保存按钮）。
- **联动规则**（用户明确要求）：
  - 新勾选 → 有 `ended` 计划就**恢复**，已有 `active` 就**不动**，都没有才按「早上一次、每次 1 个单位剂量」**新建**
  - 取消勾选 → 该成员名下的 `active` 计划改为 `ended`
  - 新建的计划 `note` 写「由长期用药自动生成，用法用量请自行核对修改」——因为系统不知道真实剂量

**关键约定（务必遵守）**
- **不能走 `addMedication`**。它内部会调 `_syncToDrugInventory()` 按 `drug_code` 给已有库存 **+1**，
  勾一盒药库存就凭空多一盒。联动必须直接写 `medications` 表。
- 联动严格限定在**当前 `elderId` 名下**；`elderId` 为空时整个跳过（不误伤其他成员）。

**易踩坑**
- **`DELETE` 必须按服药人（elder）限定**（2026-10-25 改，见 `DELETE_CHRONIC_OF_ELDER_SQL`）：
  早先按 `user_id + family_id` 一把删，同一个账号给成员 B 保存时会把成员 A 的长期用药一起删掉。
  `cm.elder_id` 为 NULL 的历史数据按库存归属 `di.elder_id` 兜底；两者都为 NULL 的残留行一并清掉，
  否则它们占着 `UNIQUE(user_id, drug_inventory_id)`，回头再勾同一个药会插不进去。
  没传 `elderId` 时退回旧行为（只按 `user_id + family_id`）。
- 同一药被勾选了多条入库记录时，返回列表要**去重**，否则倒计时卡片重复且数量翻倍。

---

## M4 · 用药计划（`medicationController` / `medications` 表）

**职责**：用药安排（药名、剂量、频次、服药时间）、服药日志、结束/删除、历史归档。

**设计意图**
- 编辑保存时会**先写一条 `status=ended` 的快照**到历史记录，再更新当前记录——用药变更要留痕。
- **48 小时规则（用户确认的原设计，不要改）**：
  创建 **48 小时内**显示「删除」（录错的兜底，直接删掉）；
  **超过 48 小时**显示「结束」（只能归档，保留历史）。**二选一**，不是同时显示。
- **结束用药要让用户填结束日期**（`PageMedEdit.endMed`，2026-10-25 加）：
  默认今天，弹自研日历（复用 `App.promptDate` + `CalendarPicker`），可选范围 **开始服药日期 ~ 今天**。
  原因：用户常常忘了及时点结束，若一律写 `CURDATE()`，历史记录里的停药日期就是错的。
  校验用纯函数 `validateMedEndDate(endDate, startDate, today)`（日期是 `YYYY-MM-DD`，直接字符串比较）。

**关键约定**
- `status`: `active` / `ended`。结束写 `end_date = CURDATE()`；恢复写 `end_date = NULL`。
- `frequency` 是**每日次数（整数）**，`times` 是 JSON 时间数组（如 `["08:00","18:00"]`）。
- **每次剂量、每日次数在「添加/编辑用药计划」里是必填项**（Issue #36）：
  label 带 `*`，保存前统一走纯函数 `validateMedDoseAndFreq(doseAmount, frequency)`（空值 / 剂量≤0 / 次数非 1~4 整数都拦）。
  三个入口都要调：`App.saveMed`（添加用药计划页）、`PageMedEdit.saveAdd`（用药安排页内联添加）、`PageMedEdit.saveEdit`（编辑）。
  以前这两个字段留空会被 `parseInt(...) || 1` 兜成 1、剂量留空就整个不下发 `doseAmount`，用户以为填了其实没存。
  处方（添加记录-处方 / OCR 处方弹框）本来就已必填，`ensureAllMeds` / `saveOcrMeds` 里那套别动。
- **服药时间段的默认勾选不能按 `slots` 顺序取前 N 个**（`MedTimesUI.defaultKeys`）：
  1 次→早；**2 次→早 + 晚**；3 次→早/中/晚；4 次→全部。
  取前 N 个会把「一天两次」默认成 早/中（用户报的线上问题，2026-10-21 修）。
  新增「按频次初始化时间段」的地方都要调 `defaultKeys`，别再写 `slots.slice(0, n)`。

**易踩坑**
- `updateMedication` 用**字段白名单**：解构出来的字段才会进 `updates`。
  **新增可编辑字段必须同时改两处**（解构 + `updates.push`），否则前端传了也被静默丢弃、
  保存还提示成功 —— `doseAmount`/`doseUnit` 就是这样丢的（M4 回归点）。
- 列表显示的剂量是 `doseAmount + doseUnit`，不是 `dose` 字符串。两者都要维护一致。
- **结束日期的「不能晚于今天」只在前端校验**：「今天」是**客户端本地日期**（`_todayLocal()`），
  后端按 UTC 之类的时区算会得到不同的「今天」，跨零点时可能误拒。别把它搬到后端去校验。
  长期用药被移除时的自动结束（`drugController` 里 `end_date = CURDATE()`）不经用户，仍写当天，这是两套路径。
- **「历史快照」不能用 `addMedication` 写，或者写了也必须让它不参与库存同步。**
  编辑用药计划保存时会写一条 `status=ended` 的快照做归档，而 `addMedication` 内部会调
  `_syncToDrugInventory()` 按 `drug_code` 命中已有库存并 **数量 +1** —— 每编辑一次药箱就多一盒。
  现在 `addMedication` 里已有守卫：`status === 'ended'` 时跳过同步（2026-10-17 修）。
  M3（长期用药联动）有同类陷阱，两处都别踩。

---

## M5 · 药品库（`drugs` 表 / `drugLibraryController` / `utils/drugLibrary.js`）

**职责**：12.9 万条国家药品参考数据 + 用户私有药品；名称/规格/容量/厂商综合匹配。

**设计意图**
- **同名药品极多**（"板蓝根颗粒" 上千条不同规格/厂家），所以匹配不能只看名字，
  要按 **名称 + 规格 + 单位容量 + 厂商** 综合评分（`scoreDrugMatch`）。
- `check` / `match` / `search` 三个端点共用 `_recallCandidates` + `_rankCandidates`：
  精确 + 模糊 + **2-gram 分词**三路召回，再综合评分排序。
- 跨单位等价：`0.25g == 250mg`（统一换算到 μg 比较）。
- 拼音首字母（`SHP` / `PFTTGP`）也要能召回——拼音与中文名没有字面相似度，
  `_rankCandidates` 里有专门的拼音兜底，否则会被 `nameScore > 0` 过滤掉。

**关键约定**
- 私有药品（`owner_user_id` 有值）只对创建者及其家庭组可见；共享数据 `owner_user_id IS NULL`。
- 下拉候选（`search`）也走综合评分排序，**不是** `ORDER BY name` —— 同名几十条时按 name 排序等于随机，
  正确那条会被 `LIMIT 20` 截断。

**易踩坑**
- 改评分逻辑后必须跑真实数据验证，纯逻辑单测看不出问题。
- 自动选中（`canAutoSelect`）要求**无冲突**：同名但规格不同时不能静默替用户决定，要弹候选给他选。

---

## M6 · OCR 识别（`backend/src/services/ocr.js`）

**职责**：拍照/粘贴文本的**类型判定**与**字段解析**。

**类型判定顺序（`detectType`，顺序本身就是设计）**
```
0. isDrugText()      ← 药品必须在最前
1. 病历（含"病历"）
2. 检查报告（报告/检验/化验/影像/超声…）
3. 处方（处方/Rp/R: 或 金额）
4. 默认 → 病历
```

**设计意图（两条互相拉扯的约束）**
- 药品判定**必须在处方之前**：处方药盒自身就印着「凭医师处方销售、购买和使用！」，
  若药品排在后面会被处方规则抢走，弹出处方表单而不是药品表单。
- 但药品在前又会把**真的处方笺**误判成药盒。解法：`isDrugText` 开头用
  `CLINICAL_MARKER_RE`（科别/费别/姓名/处方编号/临床诊断/医师签名…）先排除处方笺与病历。
- 列表里**不能放「医师」「医生」「处方」**——药盒自己就印着"凭医师处方销售…"和
  "请仔细阅读说明书并在医师指导下使用"，拿它们排除会把药盒本身排除掉。

**字段解析**
- 病历：靠 `SECTION_LABEL_RE`（主诉/现病史/体格检查/诊断/处理意见…）**遇到下一个段落标签就停**。
  之前只认【】标签和"医师签名"等页脚，而普通病历没有页脚 → 主诉会把整份病历吸收进来（曾达 548 字）。
- 诊断：起始行必须**以诊断标签开头**（不能只判断"包含诊断"，`辅助检查：详见诊断报告。` 会误判）；
  多个诊断常被挤在一行甚至**跨行断字**（"腰背" / "痛关节炎"），所以拼接后按疾病结尾词切分还原。
- 处方药品行有**两种写法**，都要支持：
  - `甲钴胺片[奇信][0.5mg*48]X1`（`specLineRe`，数字+单位\*数字）
  - `玻璃酸钠滴眼液(10ml:10mg/盒)x1盒/0.2ml滴眼`（`rxDrugLineRe`）
    注意规格里可能有**嵌套括号** `(20g:0.2g(1%)/盒)`，必须用 `.*` 而不是 `[^）)]*`
    （后者会停在 `(1%)` 的 `)` 上）。
- 药盒：取**通用名**而非商品名。通用名含剂型词，商品名一般不含。
  剂型词表是与药品判定**共用的 `DOSAGE_FORM_RE`**，缺一个剂型（如"乳胶剂"）就会退化成取第一个候选 → 取到商品名。

**关键约定**
- 拍照识别**每次只 1 张**（多张 OCR 文本拼接会导致类型判定与字段解析错乱）；
  附件上传 `/api/upload` **不受此限制**，仍可多张。
- 剂量单位支持中文写法（克/毫克/毫升），药盒常印"20克装"。
---
## M6.1 · 就诊记录与自动关联（`recordController` + `js/app.js` 关联逻辑）

**职责**：病历 / 检查报告 / 处方 / 药方 四类记录的存取，以及把报告、处方**自动挂到已有的同次就诊病历**上（`records.related_record_id`）。

**设计意图**
- 一次就诊会产生多份单据（病历 + 报告 + 处方）。用户只勾一次「关联病历」，后面的报告/处方按 就诊日期 + 医院 + 科室 + 医生 自动归到同一条病历下，病历详情里能一次看到当次就诊的全部单据。
- 匹配口径：**就诊日期 + 科室是必要条件**；医院 / 医生**允许缺失**（缺失则不参与比较）。这是为了防止 OCR 少解析出一个字段就让整个自动关联静默失效。
- 判定三步：先按 日期+科室(+医生) 缩小候选 → 再逐个做医院名归一比较（`_isSameHospital` 支持简称/别名）→ 最后候选唯一时兜底关联。

**易踩坑**
- **医生不能当硬条件**。处方笺「医师签名」通常只印姓氏（如「王」），而病历记录的 `doctor` 常常为空 —— 一旦要求两边相等，候选会被整条筛掉，表现为「明明有当天的病历却关联不上」，且不报错，静默新建出一条重复病历。现在是：任一方为空就不参与比较；两边都有值时允许「姓氏 与 全名」的包含关系。
- 报告 / 处方的 **OCR 弹框**与**页面粘贴识别**是两条不同入口，容易只改一处。两条都必须走同一个 `App._autoMatchRelated()`，否则会出现「粘贴识别能关联、拍照识别关联不上」。
- 弹框里 `_loadRelatedRecords()` 只负责**清空**（切成员时防止残留上一个成员的 ID），自动匹配要另行调用 `_autoMatchRelated()`，且必须排在 `HospitalSuggest/DeptSuggest.matchAndFill` 之后（用归一后的名称去比）。
- 表单打开时已自动关联 → 保存时 `relatedId` 非空 → 不会重复弹提示，保存时的 `_ensureRelatedRecord()` 也不会再新建病历。

**涉及文件**：`backend/src/controllers/recordController.js`、`js/app.js`（`filterRecordCandidates` / `_findMatchingRecord` / `_autoMatchRelated` / `_onOcrElderChange`）、`js/pages.js`（`_tryAutoMatchRelatedRecord`）。


---

## M7 · 前端表单防丢失（`FormDraft` + 刷新拦截）

**职责**：移动端误触下拉刷新时，不丢正在填写的表单。

**三层保护（缺一不可）**
1. CSS `overscroll-behavior-y: none`（+ 滚动容器 `contain`）——标准做法，但**微信内置 webview 不生效**
2. `_preventPullToRefresh()`：**手势层拦截**，有弹框且滚动容器已在顶部时阻止继续下拉
3. `beforeunload`：只在有浮层时拦截，兜住浏览器刷新按钮这类**非手势**触发

**设计意图**
- **不能只靠 `beforeunload` 拦下拉刷新**：Chrome 的刷新动图已经转起来了，被取消后会**卡住不消失**。
  所以下拉刷新必须在手势层拦掉，让 `beforeunload` 根本不触发。
- `FormDraft` 是最后兜底：草稿存 sessionStorage，
  - key 用**容器内字段 id 集合的指纹**（不同表单天然隔离，不用各处手写 key）
  - **只回填当前为空的字段**，服务端/OCR 预填的值不会被草稿覆盖
  - TTL 12 小时；保存成功后 `clearHere()` 清掉

**易踩坑**
- 测试文件里 require 顺序：`src/config/database.js` 在**模块加载时**就读 `process.env` 建连接池，
  必须先 `require('./helpers/db.js')` 加载 `.env`，否则空密码连库报 `ER_ACCESS_DENIED_ERROR`。

- **手势拦截的 `closest` 必须含 overlay 根节点（`#dialogOverlay`/`#modalOverlay`）**：弹框/下拉层是 `position:fixed` 居中浮层，四周是半透明遮罩。手指从屏幕顶部往下拉时，touch 常落在遮罩上——若 `closest` 链没有这些根节点，会回落到 `document.documentElement`，其 `scrollTop` 是**背景页面**滚动位置（长表单通常已滚下去 >0），于是 `if(scrollTop>0)return` 提前返回、不 `preventDefault`，原生下拉刷新照样触发且取消后卡死。修复后「是否到顶」只看手指所在容器，背景页滚动不参与判断。

---

## M8 · 留言反馈（`feedbackController`）

**职责**：Bug/建议留言、列表、详情、点赞、评论。入口在顶栏消息图标。

---

## M9 · 文件存储（`services/minio.js` + `utils/entityFiles.js`）

**职责**：图片上传与实体（病历/药品/用药）关联。

**关键约定**：先传文件拿 `fileId`，保存实体时提交 `fileIds`，由 `setEntityFiles` 建立关联。
删除实体时 `deleteEntityFiles` 一起清理。

---

## M10 · 测试（`backend/test/`）

**职责**：回归保护，防止"修一个带出另一个"。

- 入口：`cd backend && npm test`（Node 内置 `node:test`，零依赖、离线）
- 集成用例需要 MySQL；**连不上时自动 skip**（不会误报失败）
- 远程 MySQL 走 SSH 隧道：`ssh -L 3306:127.0.0.1:3306 ubuntu@82.157.202.113 -N`
- 写操作全在事务里，末尾 `rollback`，不落盘

**易踩坑**
- 测试进程不退出 = 连接池没关。`after()` 钩子里要 `db.end()` + `db.closePool()`。
- 隧道在但远端 MySQL 不可达时，连接会**挂住而不是报错**，所以 `connect`/`initPool` 都加了硬超时。

---

## M11 · 环境与第三方服务配置（`backend/src/config/env.js`）

**职责**：启动时自检 `.env`，把「缺哪一项 → 哪个功能不可用」打进控制台与日志。

**设计意图**
- **第三方配置缺失必须显式告警，不能静默**。线上事故：服务器 `.env` 丢了 `SHOWAPI_KEY`，
  药品说明书一直取不到，但 `fetchInfo` 在打日志之前就 `return` 了 —— 日志里零线索，
  只能靠「库里最后一条说明书获取于 2026-08-15」反推（2026-10-21 才定位）。
- 现在三层暴露：① 启动自检（`logEnvStatus`）；② 接口返回 `note`（非静默）；③ 前端 toast 显示原因。

**关键约定**
- `checkEnv(env)` 是**纯函数**（env 从参数传入），可离线单测；`logEnvStatus()` 才碰 logger/console。
- 分组检查：数据库 / 登录鉴权 / MinIO / 百度OCR / ShowAPI，缺任一项 → 整组不可用。
- **占位符等同于没配**：空串、`your_xxx`、`请填写`、`todo`、`changeme` 都算缺失
  （`.env.example` 里的值被原样拷进 `.env` 是最常见的漏配方式）。
- **新增任何第三方服务配置项，必须同时**：① 加进 `GROUPS`；② 加进 `.env.example`。
  漏了第 ② 步，下次重新配环境还会再丢一次（SHOWAPI_KEY 就是这么丢的）。

**易踩坑**
- 自检必须放在 `startServer()` 最前面：放在 DB 连接检查之后的话，DB 连不上时根本轮不到它执行。
- 前端拿到 `{fetched:false, note}` 时一定要 toast 出来，否则用户只看到"暂无说明书数据"。
- **`search/match/check` 的 `_formatDrug` 必须带 `description` 等说明书字段**（2026-10-26 修的 bug）：
  之前 `_formatDrug` 只输出基础字段、丢了 `description`，导致按「药名」进入药品说明书页时
  前端误判「无说明书」，每次都弹「正在获取药品说明书」并重复调 `fetch-info`（即便库里已缓存）。
  改法：`_formatDrug` 直接复用 `_formatDrugFields(r)` 再补 `score`，保证检索结果也带 `description`，
  前端据此跳过 toast 与联网查询。按 `code` 进入的 `get` 路径本来就带 `description`，不受影响。

---

## 改动速查：动这里 → 必须看那儿

| 要改的地方 | 必读章节 | 必跑用例（TESTCASES.md） |
|---|---|---|
| `services/ocr.js` | M6 | M1 类型判定 / M2 病历 / M3 药盒 + 处方解析 |
| `utils/drugLibrary.js` | M5 | M4 匹配 + M1（判定依赖评分） |
| `drugLibraryController.js` | M5 | M4 |
| `drugController.js` | M2、M3 | M5 联动 / M6 倒计时 |
| `medicationController.js` | M4 | M5；并确认没走 `addMedication` 同步库存 |
| `js/pages.js` 用药计划 | M4（48 小时规则） | M7 手工 |
| `js/app.js` `MedTimesUI` / 服药时间段 | M4（2 次→早+晚） | M9 全部 |
| `js/app.js` 保存类函数（`save*`） | M0（`finally` 解锁） | M7-10 手工（校验失败后仍能保存） |
| `js/app.js` 自动关联病历 / `recordController.js` | M6.1（医生不能当硬条件、两条入口要共用） | M8 |
| `js/pages.js` 粘贴识别 | M6.1 | M8 |
| `js/app.js` 草稿/刷新 | M7 | M7 手工（自动化测不到） |
| `backend/src/config/env.js` / `.env.example` | M11（占位符算缺失、新增项要同步两处） | M10 全部 |

---

## M12 · 安卓系统用药提醒（`services/reminderService.js` / `services/reminderScheduleService.js` / `reminderHub.js` / `routes/reminders.js` / `js/reminders.js`）

**职责**：把用药计划翻译成 WebToApp 通知服务可直接消费的数据 `{id,title,body,url}`，由 WebToApp 的前台服务弹系统通知。

**设计意图**
- 时间计算放后端，按**北京时间**（UTC+8）算，不依赖运行机器时区；客户端只需定时拉/订阅，不理解用药业务。
- 提醒 id = `med-<用药ID>-<日期>-<HHmm>`，稳定且只含安全字符；前端 `localStorage` 与后端内存按 id 去重，重复拉取不会重复弹。后端去重表按用户合并已发 id（TTL 24 小时），避免原生轮询服务与页面轮询互相覆盖导致重复；`buildDueReminders` 仅允许同分钟刚过 15 秒内的边界补推，不把历史服药点攒成一堆。多入口的本地闹钟对账在 `ReminderBridge.reconcileSchedule` 中串行执行，防止并发覆盖 `fh_reminder_schedule`。
- 后端「已推送」只存最近一个窗口在内存里：重启后同一时刻最多补发一次，客户端去重兜住。不建表、不改用药表结构。
- WebToApp 原生通道（APK 导出配置里的轮询/WebSocket 服务）在 App 后台也能工作；浏览器兜底轮询只在页面打开时生效，依赖「通知 polyfill」。WebView 被系统冻结时 setInterval 不跑、闹钟也可能挂起，只能等回到前台补发；因此 `visibilitychange` 回到前台时立刻补一次 due 轮询 + 计划对账，避免延迟到下一个轮询周期。
- 本地闹钟排程（已实现）：登录后拉 `/api/reminders/schedule?days=7`，用 `NativeBridge.scheduleNotification` 把未来 7 天服药点排成 Android 本地通知；tag = `med-<用药ID>-<北京时间日期>-<HHmm>`，稳定且可覆盖旧闹钟。用药增删改 / 退出登录时按 tag 重排或 `cancelNotification` 取消；前台每 10 分钟按最新计划对账一次，取消包括已过 triggerAt 但可能仍未触发的残留闹钟。取消 / 重排失败的 tag 留在 `fh_reminder_schedule` 缓存里下次重试，不被整体覆盖。闹钟由系统 AlarmManager 持有，不依赖静态 token，按当前登录用户生成。需要在编辑器开启 NativeBridge + 「定时通知」能力（`notificationScheduled`，默认开）。
- 精确闹钟权限（`SCHEDULE_EXACT_ALARM`）只由 WebToApp 导出的 APK 壳声明，本仓库（纯静态页面 + 后端）改不到；系统「特殊访问权限 → 闹钟和提醒」列表只列声明过该权限的 App，所以列表里找不到本 App 属于壳没声明，只能在导出 APK 时打开对应选项后重新打包，页面侧无解，别在 JS 里找绕法。
- WebToApp 的 APK 导出配置是静态的（`app_config.json`），页面 JS 无法修改；登录 JWT 不能按用户填进去。轮询服务不带设备标识，WebSocket 服务带 `X-Device-Id`（设备 ID，不是用户 ID），默认不认识本项目用户体系。原生静态通道只适合「一个 APK = 一个固定身份」，多用户场景请用本地闹钟排程或浏览器兜底轮询；若要用静态通道，Header / `?token=` 填的必须是打包时固定的推送凭证，不是登录 JWT。静态通道 + 设备绑定（按 `X-Device-Id` 关联最后登录用户）留作后续改造。
- 客户端探测上报（`POST /api/reminders/probe` + `controllers/reminderProbeController.js`）：页面把原生桥有无、接口返回数量、闹钟接受数等布尔/计数 POST 回后端，由 logger 写入 `backend/logs/app-*.log`。服务端通道不依赖 WebView console 收集，适合排查「导出日志里没有 console 行」的场景；字段白名单过滤，token / 药品正文不会落盘。

**关键约定**
- WebSocket 路径 `/api/reminders/ws?token=<JWT>`，握手时鉴权；HTTP 轮询 `/api/reminders/due` 用 `Authorization: Bearer <JWT>`，与全站一致。
- `lookaheadMinutes` 默认 15，最大 1440；只推 `reminder=true`、`status=active`、起止日期内的用药。
- **提醒只发给当事人**（Issue #20）：不能复用 `familyAccessFilter` 的家庭组共享范围，否则登录者会收到家人的用药通知；统一走 `selfReminderFilter`，按 `elders.user_id = 当前用户` 命中本人档案，手动添加的无账号成员按 `elders.family_id` 归属。
- 新增字段时确保 `buildDueReminders` 副作用最小：它必须保持纯函数，方便离线单测。

---

## M13 · 视觉主题与页内区块导航（`css/style.css` / `js/pages.js` `SectionNav`）

**职责**：全站配色（医疗信任蓝）、信息层级、首页/病历页的顶部区块导航。

**设计意图**
- 主题色统一为「医疗信任蓝」：主色 `#2563EB`、深色 `#1D4ED8`、浅底 `#EFF6FF` / `#DBEAFE`。
  粉红只作为「紧急提醒 / 关联病历 / 过期」这类功能性点缀，不做主色（C 端医疗场景容易被看成美妆/母婴，老年用户可读性也差）。
- 信息层级靠「字号 + 字重 + 颜色」三级：卡片标题深蓝加粗 17px，正文 `#1e293b` / `#334155`，辅助说明 `#64748b` / `#94a3b8`。
  可点击内容（药名、关联病历号）用**细下划线**提示可点，不再整片染成主题色抢标题的注意力。
- 首页和病历页都是三张纵向堆叠的卡片，记录多时要一直往下翻 → 顶部加常驻区块导航
  （首页：用药安排 / 开药倒计时 / 最近病历；病历页：病历 / 报告 / 处方 + 添加按钮），
  点一下滚到对应卡片，手动滑动时高亮跟着当前区块。

**关键约定**
- **不要直接改 `#2b7a78` 这类硬编码值**，新的颜色一律用上面那套蓝；确实需要点缀时才用红/橙/紫。
- 区块导航是 `SectionNav`（`js/pages.js`）：`bar()` 输出导航条，`bind()` 在页面 `afterRender()` 里挂滚动监听。
  监听挂在 `.main-content` 上且在 `bind()` 里先解绑上一次的（切换页面后 DOM 会整体替换，
  不解绑就会监听越积越多、一次滚动触发 N 次）。
- 内容是异步加载的（列表回来后才撑开高度），`loadContent` 末尾要调 `SectionNav.refresh()` 重新对一次高亮。
- 「滚到底就把最后一块点亮」的兜底只在 `scrollHeight > clientHeight` 时生效，否则内容没加载完会误判成已在最后一块。
- 改样式/页面结构后记得把 `index.html` 里 `style.css` / `pages.js` / `app.js` 的 `?v=` 版本号一起 +1。

**易踩坑**
- `.section-nav` 用 `position:sticky;top:0` + 负边距抵消 `.main-content` 的 10px 内边距，
  改 `main-content` 的 padding 时导航条的 `margin` 要跟着调，否则会出现一条缝让内容从上面漏过去。
- 底部导航的「药箱」图标要用 `fa-kit-medical`（和「家庭药箱」卡片标题一致），
  「病历」用 `fa-folder-open`：用 `fa-notes-medical` 会和相机按钮旁边的医疗十字撞脸，底部同时出现两个十字。
