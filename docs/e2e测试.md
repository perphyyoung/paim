# e2e 测试说明

基于 Playwright 的端到端测试，连接**真实应用**（真实 Rust 后端 + 真实数据库 + 真实 UI 流程）。
并行模型参考 pm 的 e2e：构建一次产物，每个 worker spawn 自己的应用实例。

## 原理

- 参考项目：[srsholmes/tauri-playwright](https://github.com/srsholmes/tauri-playwright) 的 **cdp 模式**（Windows 专属）。
  WebView2 支持 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>` 环境变量，
  Playwright 通过 `chromium.connectOverCDP` 直接驱动真实窗口，应用无需加装任何插件或权限。
- 官方文档（v2.tauri.app/develop/tests）的 e2e 方案是 WebDriver（tauri-driver）；Playwright 无官方支持，cdp 模式是社区验证过的替代。

## 并行模型

> Playwright 侧的通用经验（fixture scope 只有两级、自实现 file 级隔离、等待策略、定位坑）见 [playwright使用经验.md](./playwright使用经验.md)，本文只讲本项目的运行方式与约定。

- `global-setup.ts`：只清掉**上一轮泄漏的实例目录**（见下），不再构建。
  `pnpm e2e` 已显式完成 `typecheck → pnpm build → node scripts/build-e2e.mjs`，后者构建**带内嵌前端的调试二进制**；运行期不依赖 vite/devServer。
- `workers: 4` + `fullyParallel: false`：**用例文件间并行、文件内串行**（与 pm 一致）。
  每个 **spec 文件** 通过 `e2e-helpers.ts` 的 fixture spawn **自己的应用实例**：
  - **Playwright 只有 test / worker 两级 fixture scope，没有 file 级**，而一个 worker 会顺序跑多个文件——
    若按 worker 起实例，多个文件会共用同一个数据库（fixture 只 reload UI，不清库）而互相污染
    （`workers: 1` 时可稳定复现：03 上传的 mock 图 md5 与 02 已导入的相同 → 判重复导入 → 拿不到新图）。
    因此 fixture 里**自实现 file 级 scope**：按 `testInfo.file` 取实例，文件切换时关掉上一个文件的
    实例并起新的（含独立数据目录），代价是每文件一次应用启动（约 2–4s）。
  - 数据目录 `temp/e2e-w<n>-<序号>`、WebView2 目录 `temp/wv2-w<n>`（按 worker 长期复用，实例顺序创建不冲突）、
    上传预览目录 `temp/preview-e2e-w<n>-<序号>`（互不冲突，teardown 时删除数据目录与预览目录）；
  - CDP 端口按空闲端口动态分配；
  - teardown 由 Playwright 保证执行（用例失败/超时也算）：优雅关闭**自己 spawn 的进程**（不影响其他
    worker 与 dev 实例）后删除本轮数据目录。**顺序契约：关闭 → 等进程真正退出 → 删目录**——
    Windows 上 `taskkill` 返回 ≠ 句柄已释放，立刻删会撞 EBUSY（`paim.db`、缩略图、asset 协议读过的
    文件都还开着），后果是「用例全绿的一轮被判失败」（根因与取舍见 [lessons.md](./lessons.md) 第 21 节）；
  - 删除是 **best-effort 且绝不抛**：`rmSync` 带 `maxRetries` 重试（覆盖杀软扫描 / 句柄延迟释放），
    仍失败就把目录**改名让位**为 `*-stale-<ts>`（Windows 上目录内含被占文件也能改名）；
  - `序号` 每轮从 0 重新计数，故泄漏的目录会被**下一轮同 worker 同序号复用**（带着旧库：同 md5 的图会被
    判重复导入）——所以 globalSetup 起跑前必扫一遍残留；`paim.log` 里 `[cleanup]` / `[global-setup]`
    前缀就是这类事件的记录。
- **不做全局强杀**（按名杀 paim 会误伤正在用的 dev 实例）；极端场景（globalTimeout 强杀 worker /
  进程崩溃）可能留下残留进程，此时下一轮该 worker 会因 `paim.db` 被占用而启动失败——
  按报错关掉残留实例即可（`paim.log` 有 `[app] 进程退出` / `[cleanup]` 记录）。

## 测试缝与环境变量

| 环境变量                    | 生效条件   | 作用                                                                                                                          |
| --------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `PAIM_DATA_DIR`             | debug 构建 | 数据目录重定向（e2e 指向 `temp/e2e-w<n>`）；同时作为 e2e 实例标识：跳过全局快捷键注册（热键是系统级单例资源）                 |
| `PAIM_E2E_MOCK_IMAGE_PATHS` | debug 构建 | `select_images` 命令直接返回其 JSON 路径数组，绕过原生文件对话框（见 `commands/image.rs`，参考 pm 的主进程 dialog mock 模式） |
| `PAIM_EMBEDDING_MOCK`       | debug 构建 | 相似度改用假 embedding（`MockEmbedder`）：按输入派生确定性伪向量（同输入同向量；任意两条只有 ≈0.1 的各向异性基线），索引与检索不再依赖真实 llama.cpp 服务。fixture 固定注入，阈值判定用例见 `e2e/11` |

原生文件选择对话框无法被任何 webview 自动化工具驱动，所以必须在对话框调用处内建测试缝。
mock 是进程级环境变量，生产环境不存在，不影响发布路径。

前端另有一个非环境变量的测试缝：

- `localStorage.paim.blockSize`（见 `src/composables/usePagedBlocks.ts::BLOCK_SIZE_KEY`）覆盖主页列表的块大小（默认 200）。
  常规用例的数据量落在单块内、走不到块级分支，`e2e/07` 把它压到 2 条来造多块场景。
  块大小只在页面加载时读一次，写完必须 reload 才生效；localStorage 随同 worker 的其它 spec 文件
  共用同一 WebView2 profile，用完需清理（见该文件的收尾用例）。
- 块级故障注入（失败重试、慢响应防串台）**不在 e2e 做**：它需要在页面侧包装 IPC，而真实 Tauri 里
  `window.__TAURI_INTERNALS__` 及其成员由注入脚本用 `Object.defineProperty(…, { value })` 创建
  （tauri 的 `manager/webview.rs` 建对象、`scripts/core.js` 挂 `invoke`），**不可写也不可配置**，
  页面 JS 既不能赋值替换、也不能重新定义；Tauri 官方的 `mocks.mockIPC` 只在**非 Tauri 环境**可用
  （那里该对象是 mocks 自建的普通对象，随便改）。
  这两条行为改由前端单测覆盖：`src/composables/usePagedBlocks.test.ts`（`pnpm test:ui`）用可控的
  假 `load` 精确编排失败与延迟时序，见 [项目架构.md](../项目架构.md) 的「前端单元测试」。

- **命令级测试缝**（`src-tauri/src/commands/e2e.rs`，一直有效、无 UI 入口），供用例直接操纵磁盘 / 读 DB，走统一的 `invokeCommand` 语义化封装：
  - `e2e_delete_image_thumbnail(imageId)`：删指定图像的**缩略图磁盘文件**（不删 DB 记录、不删原图），返回缩略图相对路径（供断言重建结果），DB 无 thumbnail_path 则返回 null；
  - `e2e_get_image_paths(imageId)`：读 DB 的 `file_name / relative_path / thumbnail_path`（thumbnail_path 为 NULL 时空串）。
  - `e2e_is_window_visible(label)`：读指定窗口当前是否可见（窗口不存在返回 null）。专给「隐藏复用而非销毁」的窗口用：这类窗口的页面仍留在 CDP 里，且页面侧 `document.visibilityState` 实测不随窗口隐藏变化，只能从窗口侧判断它是否真的关掉了（用例见 `e2e/10`）。
  - `e2e_store_vector(kind, id, dim)`：给指定行（`kind = Image | Prompt`）写入**指定维度**的确定性伪向量。用途：制造「库里混有不同维度的向量」的现场——真实索引由假 embedding 固定产出 2048 维，UI 造不出「旧维度」，只能从这里注入（用例见 `e2e/20`）。

  运行中删文件的原子操作无法用 UI 表达（无对应按钮），故这里用命令测试缝代替；「关闭应用后删文件」的真实进程外场景则用 `restartApp` 配合其 `afterCloseHook`（NodeJS `fs` 直删），见下方复用约定。

## 运行

```bash
pnpm e2e              # 全部用例（文件间并行）
pnpm e2e --grep 上传  # 单个用例
```

- `pnpm e2e` 显式执行完整前置链：`pnpm lint` → `pnpm lint:e2e-locators` → `pnpm typecheck` → `pnpm build` → `node scripts/build-e2e.mjs` → `playwright test`。`pnpm build` 只生成前端 `dist`，`scripts/build-e2e.mjs` 只做 Rust 编译并把 `dist` 打进 e2e 调试二进制，二者不重复。
- `tauri.conf.json` 不再设置 `beforeBuildCommand`；直接调用 `pnpm tauri build` 或 `playwright test` 会绕过前置，不作为标准入口。
- 首次 e2e 构建需编译 Rust；globalTimeout 10 分钟。
- 测试期间会弹出多个应用窗口（每 worker 一个），属正常现象。
- e2e 实例与正常 dev 实例（1420）互不干扰；若报「paim.db 被占用」，是上一轮异常退出泄漏的实例还开着数据目录，关闭它即可（`paim.log` 有记录）。
- 应用与测试侧日志统一写在项目根 `paim.log`（测试侧带 `[E2E w<n>-<序号>]` 前缀，`<序号>` 是该实例在本 worker 内第几个文件，用于区分同一 worker 的多个文件实例），失败排查先看它，控制台只保留 playwright 自身的用例结果输出；
- 测试侧日志有输出级别阈值，在 `playwright.config.ts` 的 `PAIM_E2E_LOG_LEVEL` 修改：默认 `debug`（用例步骤、连接过程等全量落盘，便于排查）；跑全量嫌噪声多时临时改为 `warn`（只记 pageerror/失败请求/4xx/`[diag]` 等异常信号）；
- 每个用例有**分节标记**（`[TEST]` 行，由 `testSection` auto fixture 自动记录，spec 侧无需写）：开始记 `▶ <文件> › <用例标题>`，结束记 `✓ 通过 <耗时>` 或 `✗ <状态> <耗时> — <失败原因首行>`。与业务日志同阈值（`info`）——默认 `debug` 下写入，改 `warn` 后不写；
- **e2e 文件夹内的日志埋点（`[step]`/`[diag]` 等）长期保留，不要在排查后删除**——噪声靠级别阈值控制（跑全量嫌吵时可临时把 `PAIM_E2E_LOG_LEVEL` 改为 `warn`）。此约定仅限 e2e 目录；应用代码（前端/后端）的临时排查埋点仍按 [日志使用说明.md](./日志使用说明.md) 的建议，定位后清理。
- `[connect]` 行（fixture 连上应用时记录，含尝试次数）是排查测试超时的边界标记：超时且无该行 → 应用启动/CDP 未就绪（往 webview 启动方向查）；有该行 → 应用正常，问题在用例步骤本身（结合 `[step]` 行定位到具体步骤）。尝试次数也直观反映应用启动耗时。

## 复用约定（e2e-helpers.ts）

`e2e/e2e-helpers.ts` 是 e2e 目录的**共用基础设施**（文件名与 `e2e-logger.ts` 对齐，均为 `e2e-` 前缀）。
判定与要求：

| 要求 | 说明 |
| --- | --- |
| spec 只写场景 | **spec 文件里只保留「被测场景的步骤与断言」**；与被测功能无关的样板（怎么点进去、怎么查后端、怎么等 toast）一律下沉到 `e2e-helpers.ts` |
| 下沉判据 | 出现第 2 个用例/文件要用同一段代码 → 下沉。单次使用且紧耦合本场景的步骤（如「右键替换图像」）留在 spec 内 |
| 命名 | 名字要能自解释、带动作对象：`createPromptViaDialog` / `openPromptDetail` / `getItemTagNames` / `expectToastAndDismiss` / `uploadImageWithPrompt`。**不要**用 `helper`、`util`、`doIt` 这类无信息量的名字，也不要用缩写 |
| 内容分块 | ① 应用实例 fixture（`test` / `AppHandle`）② 页面操作（导航、建数据、开弹窗、toast 等待）③ 后端直查（`invokeCommand` + 语义化封装）④ PNG 生成。**新增内容按块归位，不随手追加到文件末尾** |
| 开关设置面板 | 两个悬浮面板各有 helper（都幂等：面板已打开则复用，避免遮罩拦下再次点击）：`openSettings` 开通用设置（标题栏齿轮入口）、`openSimilaritySettings` 开相似度设置（侧栏底部齿轮上方那枚向量图标入口）、`closeSimilaritySettings` 点面板 ✕ 关闭；定位靠面板根节点 `role=dialog` 的 `aria-label`（`"设置"` / `"相似度设置"`），不再按页签切换。帮助面板（侧栏底部最上一格问号）**未抽 helper**——定位逻辑只此一处使用，就近留在 spec 内（见 e2e/21） |
| 进程级重启 | `restartApp(app, afterCloseHook?)` 属于①应用实例 fixture：关掉本实例进程→（可选 afterCloseHook 在文件句柄释放后做外部改动）→用同 dataDir/同 CDP 端口重新 spawn 并连上。**专用于「关闭应用后外部改数据 → 重开验证」**（如 e2e/09 删缩略图）；与 mock 图相关的 app.child/app.browser/app.page 引用会被原地更新。这类用例本身耗时就大（关进程 + 等端口释放 + 重新 spawn + 连 CDP 固有耗时近 5s，接近默认 10s 预算），按下一条「超时」行处理 |
| 超时 | **默认不写 `test.setTimeout`**：Playwright 默认 10s 对绝大多数用例够用。**只有真实跑过、确实超时**的用例才放宽，且**放宽上限 15s**（`test.setTimeout(15_000)`）；**超过 15s 说明单个用例承担了太多步骤，改为切分用例**（如「操作」与「重开/重启后验证」拆成两条），而不是继续加时间。没跑过就预设一个更大的数字属于凭空猜测，会掩盖真实问题 |
| 调后端命令 | 一律走 `invokeCommand<T>(page, cmd, args?)`，不要在 spec 里重复写 `window.__TAURI_INTERNALS__` 访问样板；常用命令再封一层语义化函数（如 `listPrompts` / `getImagePromptsMap` / `getItemTagNames` / `listTrashedImageIds`） |
| 封装里的断言 | helper 可以做**前置校验断言**（如 `findPromptIdByContent` 找不到就 fail 并带内容），但不要替 spec 做被测行为的断言 |
| 副作用 | 会改数据的 helper（建提示词/上传图像）在文档注释里写明改了什么；点击类 helper（`expectToastAndDismiss`）说明为什么要点掉（toast 居中且本体 `pointer-events-auto`，不消失会挡住后续点击） |

改动 helper 后跑 `npx tsc --noEmit -p e2e`（已纳入 `pnpm check`）；涉及全部用例的改动需完整跑一次 `pnpm e2e`。

## 定位器约定（名称一律精确匹配）

两个详情弹窗共用一套按钮名，名称类定位默认是**子串匹配**，会互相吞并：既会**误红**（strict mode 命中多个），也会**误绿**（断言 A 却命中 B，如 `getByTitle("收藏")` 命中 `取消收藏`）。已发生的例子：`getByLabel("提示词内容")` 同时命中内容输入框与相似检索按钮 `以提示词内容搜索相似项`；上传预览的 `getByTitle("e2e-upload.png")` 撞上卡片底部 `文件名：e2e-upload.png`。

| 规则 | 说明 |
| --- | --- |
| 作用域 | 先 `getByRole("dialog", { name: … })` 再定位；嵌套层用 `.first()` / `.nth(i)` 时在用例内注明层叠顺序依据 |
| 名称精确 | **`getByTitle` / `getByLabel` / `getByPlaceholder` / `getByAltText`：全仓一律 `exact: true`**；`getByRole(role, { name, exact: true })` 与 `getByText(x, { exact: true })` 在详情作用域内强制（页面级动态文案多，靠 review） |
| 动态值不裸调 | 文件名 / 内容 / id 这类动态值**禁止裸 `page.getByTitle(x)`**：必须 scope 到所在弹窗或卡片（如 `getByRole("dialog", { name: "上传图像" }).getByTitle(文件名, { exact: true })`） |
| 结果页卡片内按钮 | 相似结果页的卡片内按钮（如「合并提示词」图标）用 `similarResultCard(pane, id)` 定位到**某一栏内的指定卡片**再 `getByRole("button", { name, exact: true })`——主页上同 id 的卡片也在 DOM 里，不 scope 会命中多个 |
| 子串场景 | 动态计数用锚定正则（`^关联图像（\d+）$`）；确需子串的调用在该行注释 `locator-allow-substring` 说明理由 |
| 状态断言 | 「A ↔ B 文案切换」不靠标题互斥断言：收藏按钮固定 `aria-label="收藏"` + 断 `aria-pressed`；安全评级是 `checkbox[name="安全评级"]` 断 `checked`；编辑开关断 `aria-pressed` |
| 新增语义 | 给元素补 `aria-label` / `title` 前先 `rg -n 'name: "'` 查子串关系：同一弹窗内的可访问名不得互为子串（`收藏` ⊂ `取消收藏`、`关闭` ⊂ `关闭查找`、`提示词内容` ⊂ `以提示词内容搜索相似项`） |
| 强制手段 | `pnpm lint:e2e-locators`：title / label / placeholder / alt 查**全仓**，text / role-name 查两个详情作用域，缺 `exact` 直接失败；`--fix` 自动补，`--all` 查看 text / role 的页面级历史欠账 |

## 文件索引与命名

文件名 = `序号-<功能>-<介词>-<作用页面>`（kebab-case，长没关系，精确优先）：

- **功能** token 取按钮 / 命令的真实语义（`upload-image` / `import-external-image` / `replace-image` / `create-prompt`），不写页面名；
- **介词**区分入口形态：`on` 主页 / 列表页，`in` 弹窗与详情，`across` 多入口，`global` 全局组件；
- **页面** token 对齐组件名：`image-page`（ImagePage）、`prompt-page`（PromptPage）、`image-detail-modal`、`prompt-detail-modal`、`both-detail-modals`；
- 序号一旦分配**不复用、不重排**（日志前缀、数据目录、外部引用都依赖它）；
- **e2e 目录外的文件引用一律只写 `e2e/<序号>`**（文件名会改，序号不会）：序号含义查下表。

| 序号 | 被测功能 | 入口 / 作用页面 |
| ---- | -------- | --------------- |
| 01 | 上传图像：附带提示词建关联；提示词内容支持「规范化」（只改草稿、上传后按规范形态落库）；一批两张共用同一提示词；**不附提示词**上传 → 图像详情内「新建提示词」创建并关联，同一枚入口文案随关联态切换（新建提示词 ↔ 编辑提示词） | 图像主页 → 上传弹窗 / 图像详情弹窗 |
| 02 | 新建提示词：新卡片置顶、弹窗内选图关联 | 提示词主页 → 新建弹窗 |
| 03 | 替换图像：同内容文件（SameImage）/ 不同内容（Replaced → 旧图进回收站）；关联是**复制**而非迁移——旧图保留原提示词/标签，从回收站恢复后信息完整（e2e 直连恢复后校验） | 图像详情弹窗 |
| 04 | 从外界导入图像：落库并关联当前提示词 | 提示词详情弹窗 |
| 05 | 标签自动补全与提交：详情输入、跨域候选、主页批量 | 提示词详情 + 图像详情 + 主页批量弹窗 |
| 06 | Toast 组件自身行为：停留时长 / 点击关闭 / 堆叠 / 层级 / 离场 | 全局（触发点跨主页与详情） |
| 07 | 分块列表：跨块滚动时远端块按需补齐 | 提示词主页 |
| 08 | 收藏 / 安全评级切换：弹窗即时反馈 + 落库 + 关闭后主页同步 | 图像详情 + 提示词详情 |
| 09 | 缩略图懒自愈：磁盘缩略图被删后自动重建并刷新卡片背景（含进程重启后自愈、运行中不重建两个场景） | 提示词主页 |
| 10 | 全屏查看：双击图像详情大图在独立查看窗口里显示（图像 / 文件名 / **备注 / 尺寸 / 大小** / 标签 / 导航索引 / 关闭钮），左上信息条与详情页同格式（尺寸 `W × H`、大小 `formatSize`）；右上角「在图像详情页打开」→ 隐藏查看器并让主窗口按该 id 打开详情；关闭后详情弹窗不受影响 | 图像详情弹窗 |
| 11 | 相似度检索：两个详情各有两个图标入口（内容右上角 / 图像右下角，**两个「图像右下角」入口都 hover 才显示**：图像详情大图、提示词详情关联图；e2e 用 aria-label + dialog scope 区分，点前先 hover 缩略图）；**四个入口的结果页源缩略图都要真的解码出图**（只看自然宽度 > 0，不关心 URL 与实现）→ 合并结果页（左相似图像 / 右相似提示词）；两栏条数 / 阈值 / 重置 / 重查互相独立；源文案规则；跨模态点击跳另一类详情；嵌套详情内继续搜索与「槽位」收敛（底部详情不动、各层最多一个、**换槽后内容确实换新**）。结果页是**页面级单例**：从别的详情再搜只**就地换源**（`similarResultModal` 恒 `toHaveCount(1)`）；点结果只在结果页**之上**叠开详情、**结果页保留**（不再自动收起）；只能点 ✕ / 遮罩 / Esc **显式关闭**（`closeSimilarResult`），且收尾必须**自顶向下**关闭（先关结果页之上点开的详情 → 再关结果页 → 最后才是它下面的原始详情） | 图像详情 + 提示词详情 |
| 12 | 全屏与详情导航：双击第 N 张以第 N 张开场（索引不错位）；← / → 每次只走一格、末项不越界；**序号输入框**可按序号直接跳转（越界夹到边界、非法回退）；**跳到未加载块的条目**时左上文件名按 id 补全（用小块大小造多块，不显示占位「—」）；叠加层（嵌套详情）打开时底层不被 ← / → 穿透；多图导航后在查看器点「在图像详情页打开」→ 关全屏、切到图像页并打开**当前这张**（用原图 src 断言，避免依赖与关联顺序相反的主页索引） | 提示词详情（从外界导入多图）→ 查看器窗口 / 两个详情弹窗 |
| 13 | 特殊标签计数刷新：批量添加（提示词主页）/ 拖拽添加（图像主页）后「无标」chip 应消失；图像主页「无标」筛选下全选批量加标签后，列表按原筛选重载（卡片消失、chip 消失），点「清除已选标签」两张卡回来；拖拽加标签同样按筛选重载（两条入口各一条 e2e）；两个主页卡片单张收藏后「收藏」chip 应出现 / 消失；相似度设置增量索引后「无向」chip 应消失；通用设置面板仍可打开且无左栏页签（冒烟） | 提示词主页 + 图像主页 |
| 14 | 二级跳转与三级链路：嵌套图像详情可「编辑提示词」、嵌套提示词详情可「查看图像详情」（嵌套态入口可用）；目标只落进对应槽位、不新增层，换槽后内容换新，底部原始详情不动；三级链路的第三跳若目标**已在槽里**则必须把它置顶（否则按钮可用却点了没反应）；嵌套详情内保存（内容变化）后**宿主同步不得自激**——曾因 revision 订阅者反向播报致 release 卡死（两条回归用例：嵌套提示词详情内保存、嵌套图像详情内切换收藏，均断言操作能完成 + 详情可逐层关闭） | 提示词详情 + 图像详情 |
| 15 | 相似提示词合并：源为提示词时点结果卡右上角「合并提示词」图标 → 弹窗两侧词级 diff（独有部分红底）、合并内容预填公共部分、关联图像取并集；确认后新建一条、原两条软删进回收站、全部详情收起回主页。负向：源为图像时跨模态结果卡的合并图标**存在但禁用**（`disabled` + title「仅提示词源可合并」，点不出弹窗）。另钉两条多行原文：`textContent` / `innerText` 逐字等于入库内容（硬换行不得被 button 吞掉），可点击红段不得跨硬换行（点第一行末尾段只插该行，不连带下一行） | 提示词详情 → 相似搜索结果页 |
| 16 | 两个回收站：trash 卡骨架（「删除于 …」副标题、恢复 / 彻底删除 2 钮、卡片本身不可点）；关联信息的回收站语义是「只要关联关系还在就显示」（提示词与关联图像两边都软删时，各自仍显示首图 / 首条关联提示词）；单项恢复后卡片从回收站消失（唯一项恢复后出空态）、条目回到主页与后端列表。不在范围：删除确认弹窗、清空回收站、彻底删除 | 提示词主页 + 图像主页 → 回收站 |
| 17 | 跨实体详情快照失效（`17-cross-entity-detail-snapshot-invalidation`，此类问题**总表**）：删除 / 恢复 / 彻底删除后重开详情不得命中陈旧关联列表（删除期间写入的空列表、删除前写入的幽灵列表）**以及另一侧改了内容/标签后本侧重开仍命中旧快照**（图像加标签 → 提示词详情的关联图像看不到新标签；提示词改内容 → 图像详情的关联提示词文案不更新），两侧同构（relatedImagesCache / relatedPromptsCache）；修复＝删除态与「改实体」两类变化都整池 clear 对侧缓存，统一收口在 `src/views/detailEntityInvalidation.ts`（键是对侧 id，受影响条目无法精确枚举），故本文件的删除 / 恢复必须走 UI（直连后端会绕过钩子）；标签的三类入口（详情内编辑 / 批量工具栏 / 拖拽打标）都要接同一失效钩子，批量与对称两向均有 e2e；另覆盖页面级入口「新建提示词并选图 → 图像详情多出新条」「解除关联 → 对侧详情不再显示」「标签管理改名 → 两侧详情标签同步（含搜索过滤后重命名）」「提示词单张加标签 → 图像详情」「图像改安全评级 → 其他图像详情里该提示词的安全状态同步（`e2e_set_mock_image_paths` 把 select_images 覆盖为多张，一次上传两张图 + 同一提示词；先写旧缓存再断言）」「清空图像 / 提示词回收站 → 对侧详情同步消失」「替换图像 → 提示词详情关联图像缩略图换成新图（比对缩略图 src 变化，避开文件名相同/标签迁移）」「合并提示词 → 图像详情的关联提示词换成合并后的新条（复用相似搜索 + 合并弹窗）」。至此所有写入口（删除态 / 字段 / 标签三类 / 上传 / 新建 / 合并 / 替换 / 安全联动 / 解除关联）均已覆盖 | 提示词详情 + 图像详情 |
| 18 | 提示词编辑保存的向量规范化闸门 + 详情索引状态标志：canonical_text 仅排版调整时静默保存、向量保留；实质修改（非空白字符变化）仅**已索引**时弹确认框（取消留编辑态且不写库、确认后向量失效），未索引时无确认框直接保存；标志为纯展示不可点的蓝 / 灰图标（向量计数直查 `prompt_embedding_status`，不依赖相似度设置 DOM）；另覆盖编辑态的「规范化」按钮（内容字段右上、复制左侧，**仅编辑态**；同一按钮亦在「新建提示词」两处入口的输入框右上——提示词主页弹窗与图像详情无关联态，新建无编辑态门槛、同样只改草稿、确定后才落库，见 01 / 02）：点击只把 canonical 形态填回输入框（不落库）→「取消」可弃（取消即把草稿重置回库内值，重进编辑态是原文；`list_prompts` 校对库内仍原文），点「保存」才写入且无确认框、向量保留 | 提示词详情 + 图像详情 |
| 19 | 统计弹窗的表格结构：单表三列（统计项 / 提示词 / 图像）；名称列按三段排序（非特殊标签 → 两域同名特殊标签 → 仅某一域有的特殊标签）；本域无此项的格子渲染 `-`，两域共有的项两侧均为计数 | 统计弹窗 |
| 20 | 向量维度不一致（疑似换过 embedding 模型）的三道防线：①相似度设置摆出各维度条数分布（单维度只报维度、不渲染按维度清空；混维时列出每维度条数并可只清掉旧维度）；②增量索引时新向量维度与本表已存（唯一）维度不一致即**终止**（那条不入库、不计失败），原因留在相似度设置；③检索时「本表没进结果的条数」随命中一起回传（**维度不一致被排除**的条数 + **尚未建立向量**的条数），结果页对应栏位**并列提醒**（两类提醒各自成条、各占一行，窄栏折行不粘连；空态的「没有达到阈值」文案保留不互斥，`e2e/20` 用 `role=status` 下的 listitem 数量与纵向位置断言）。造旧维度用命令缝 `e2e_store_vector`（假 embedding 固定 2048 维，UI 造不出别的维度） | 相似度设置 + 相似结果页 |
| 21 | 帮助页面：侧栏问号入口可打开帮助面板；三个小节以**横向页签**切换（快捷键 / 功能速览 / 数据与文件位置），默认「快捷键」且同时只渲染一个 `tabpanel`，逐页签断言内容，可关闭 | 全局（侧栏入口） |
| 22 | 主页搜索的正则模式（两页对称）：搜索框右侧 `.*` 开关（`aria-pressed` + localStorage 持久化）、`/.../` 包裹等价开启；正则整词 `\bsole\b` 不命中 camisole / console（子串模式会命中）；非法正则**先于 SQL 校验**：直接返回 0 条 + `invalid_regex` 标记，空态明确显示「非法正则表达式」而不是「未找到匹配」（不报错、不触发块加载重试；失败模式进负缓存）；提示词页按标题/内容列验证，图像页按标签列验证（两页共用 `ListQuery.search_mode`，后端走 `infra::regexp` 注册的 SQLite `REGEXP`） | 提示词主页 + 图像主页 |
| 23 | 搜索说明浮层：搜索框右侧「?」打开，含搜索范围（提示词含标题 / 内容 / 翻译，图像只有文件名 / 备注 / 标签）、正则模式入口、已支持 / 明确不支持语法表与「非法正则表达式」提示；再次点击、Esc、点外部均可关闭且 `aria-expanded` 同步。语法行为本身由 Rust 单测（`regexp.test.rs` 的 `help_examples_match_documented_behavior`，说明里的示例即用例）覆盖，e2e 不逐条跑正则 | 提示词主页 + 图像主页 |
| 24 | 主页卡片层面的跨实体同步（**不涉及详情弹窗**）：提示词主页删除卡片 → 图像主页卡片正文（关联提示词内容）清空；图像主页删除卡片 → 提示词主页卡片背景（关联首图）消失。验证 `markPageStale` + KeepAlive 激活重载后卡片投影更新，与 17 的详情快照失效互补（`24-home-card-cross-entity-sync`） | 提示词主页 + 图像主页 |
| 25 | 主页随机排序：洗牌钮（逆序右侧、常显）点一下即进入随机（**不必**先在下拉里选「随机」）；同 seed 顺序稳定（切走再切回、整页刷新后都不变）；再点洗牌钮换种子后顺序变化；可见卡片 id 无重复；随机序卡片底部固定显示身份字段（提示词 = 标题、图像 = 文件名），不留空。后端稳定性（同 seed 全序 / 分页切片无重无漏 / desc 反转 / 全选 id 同序）由 Rust 单测覆盖 | 提示词主页 + 图像主页 |
| 26 | 标签合并（只支持两个）：工具栏「合并标签」进入选择模式 → 标签左侧复选框勾选两个 → 弹窗内单选「目标标签」（方向不再由勾选顺序决定）→ 确认；源标签的关联迁到目标（复合主键去重，交集实体不重复）、源标签删除、目标计数变为并集。选满两个后其余复选框禁用，取消确认保留选择。标签管理保存后统一走 `invalidateAfterTagManager`（本侧详情标签缓存 `promptTagsCache`/`imageTagsCache` + 对侧详情快照），图像域验证详情同步，提示词域验证数据层与域内标签表清理。被合并掉的源标签也进回收站（快照为合并前的关联，恢复后与目标并存），e2e 用 `list_trashed_tags` 断言 | 图像标签管理 + 提示词标签管理 |
| 27 | 标签回收站：删除标签进回收站（保留名称 / 关联数 / 删除时间快照），恢复时重建标签与关联（同名活动标签存在则合并、实体已删 / 已彻底删跳过、组已删落未分组）；彻底删除与清空不可恢复。入口在标签管理工具栏「+ 新建标签」与「+ 新建组」之间，复用全屏回收站面板（`TrashOverlay`）；回收站以 `baseModal + 1` 叠在管理之上，关闭后回到管理（不丢搜索/滚动状态），e2e 有「关闭后管理仍可见」断言。恢复遇到同名活动标签时不静默合并：弹「标签已存在」框，可选「合并到现有标签」或「先重命名现有标签」（重命名成功后自动继续恢复），两条路径均有 e2e。卡片复用 `MediaCard` 的 trash 变体：hover 显示「恢复 / 彻底删除」图标，正文为关联数、标题为标签名、副标题为删除时间，与主回收站一致。全量备份 dataVersion 升到 v3：两张 trash 表随整库快照导出，v1/v2 旧包导入后由 `db::init` 补空表 | 图像标签管理 + 提示词标签管理 |
| 28 | 压缩并替换 PNG 图像：图像详情右键在「替换图像」下一行；点击先弹确认框（说明仅支持 PNG、保留 workflow），非 PNG 直接 toast「仅支持 PNG 图像」且不弹框；确认后压缩为有损 WebP（quality=100 / method=6）并把 PNG 的 workflow 写入 WebP EXIF（ImageDescription: "Workflow:..."），随后走标准替换流程（旧图进回收站、关联复制、详情切到新图）；新图显示名为 `paim-{原显示名去扩展名}.webp`，非法字符替换为 `_`；压缩后详情图必须**真的解码**（`naturalWidth > 0`，容器写坏时 `<img>` 仍在只是破图）；另有「RGBA + workflow」用例：`writePng(..., { alpha: true, workflow })` 生成带 tEXt 的 RGBA 源图，压缩后同样断 `naturalWidth > 0`（普通 RGB PNG 没有 tEXt、根本不会写 EXIF，覆盖不到容器那条路径） | 图像详情弹窗 |
| 29 | 提示词详情「关联图像区域最大化 + 拖拽排序」：标题行「最大化」→ 全屏网格（z=56，盖住详情、低于子弹窗）→ 拖拽缩略图调整顺序（目标项**卡片内侧** 4px 蓝色内阴影（外侧负偏移会被滚动容器裁剪，首/末列尤其明显）、源项淡出、顶栏中间提示「松手插入到第 N 位」；遮罩不响应点击关闭，只能点右上「完成」退出，避免拖到第一列左侧误关；入口仅图标；drop 即调 `reorder_prompt_images` 写 `sort_order`）→ 详情网格与首图/封面同步；失败 toast 并回滚 | 提示词详情弹窗 |
| 30 | 主页工具栏平分：提示词 / 图像主页工具栏 5 个子元素（新建、搜索、回收站、排序、滑杆）等宽，列宽总和 + 间距等于容器宽（无空出/挤压），子元素内容不横向溢出；另：标签管理工具栏合并排序后 6 等分，标签筛选区与图像选择弹窗的「排序 + 逆序」均复用 `SortGroup` | 提示词主页 + 图像主页 + 标签管理 + 图像选择弹窗 |
| 31 | 图像主页排序联动：排序依据第一项为「更新时间」（与提示词侧一致），默认选中；切换「文件大小 / 文件名 / 更新时间」时，卡片底部信息条同步变为「大小：…」「文件名：…」「更新时间：…」 | 图像主页 |
| 32 | 图像选择界面完整用例组（`e2e/32-image-picker.spec.ts`）：① 标签筛选可搜索（无匹配提示、面板滚轮不关闭、选中回显、Esc 关闭）；② 相似度排序（`e2e_seed_similarity_vectors` 可控向量 → 分数 `1.000/0.707`、阈值 0.5、启用时筛选禁用、再点回默认）；③ 缩略图缓存未命中回退（相似度结果里的卡片也显示缩略图）；④ 缩略图文件丢失自愈；⑤ 嵌套提示词详情中开在嵌套层之上（`elementFromPoint` 命中「图像选择界面」） | 提示词详情 → 图像选择界面 |
| 33 | 主页卡片悬停原图预览：停留满 1s 才浮出（延迟内不得出现浮层）、显示的是**原图**（mock 原图 2×2，用 `naturalWidth === 2` 与 200×200 缩略图区分）、移出即关；延迟/滚动/批量等状态机分支放 `src/utils/homeCardHoverPreview.test.ts` | 图像主页 + 提示词主页 |
| 34 | 单行字段回车直接保存（`34-enter-save-single-line-fields-in-both-detail-modals`）：图像详情编辑态文件名 input、提示词详情编辑态标题 input 按 Enter 复用 saveFields（校验/写库/退出编辑态/ toast「已保存」，与点保存同链路；未索引无确认框）；为定位补 aria-label「文件名」/「标题」 | 图像详情 + 提示词详情 |
| 35 | 备忘录核心链路：新建（标题 + Markdown 正文）→ 600ms 自动保存 → 「添加引用」一次选两张图像 + 一条提示词 → 插入占位符后分栏预览渲染两张可加载原图（`img[alt=文件名]` + `src=asset.localhost` + `naturalWidth=2`）且 bounding box 同一行并排 → hover 第一张图调整高度到 240px，断言两张图同时变 240px、自动保存后正文有两处 `?h=240` → 自动保存后图像 / 提示词正文点击不跳转；右上「打开详情」按钮默认 `opacity=0`，hover 所属卡片后 `opacity=1`，点击分别打开嵌套详情；直查 `list_memo_ids` / `get_memo` 断言两条图像 source_id 与提示词 source_id | 备忘录主页 → 引用选择器 → 备忘录详情 |
| 36 | 备忘录回收站：删除（确认框）→ 回收站「恢复」→ 空态 → 关闭后主页可重新打开该条，正文仍可见 | 备忘录主页 → 备忘录回收站 |
| 37 | 备忘录左右对照与自动保存：默认分栏，左侧输入 Markdown 后右侧实时出现对应正文；只填正文时正文下方状态栏显示「标题不能为空」且标题 `aria-invalid="true"`，补标题后 600ms 显示「已保存」；切「预览」隐藏 textarea、切「源码」隐藏预览，两者均占满详情区可用宽高；切回「分栏」两者并存；离开再进入自动打开第一篇；无编辑 / 保存 / 取消按钮 | 备忘录主页编辑态 |
| 38 | 提示词详情导入图像继承安全评级：提示词设为敏感后「从外界导入图像」→ 新图像落库为敏感；已有敏感图像通过「从图像选择界面导入」关联到安全提示词 → 图像变安全；直查 `is_safe` | 提示词详情 → 两个导入入口 |

## 约定（速查）

| 场景 | 做法 |
| --- | --- |
| 处理 toast | 业务用例一律 `expectToastAndDismiss(page, 文案)`：**断言可见后直接点掉**（点击本体即 `dismissToast`），不要等它自动消失（success/info 停留 2.5s、error/warning 4s，点多处就是几十秒）。toast 自身行为（停留时长/点击关闭/多条堆叠/层级/离场不拦截）**只在 `e2e/06` 覆盖**，业务用例不重复验证；只断言不点掉的场景（用例末步、后面无 UI 点击）用 `expectToast` |
| 新建用例文件 | **按功能分配**：文件名 = `序号-<功能>-<介词>-<作用页面>`，文件序号从上节「文件索引与命名」取下一个号（序号不复用、不重排）。一个文件一个功能；**同一功能的不同入口各自成文件**（上传走图像主页、从外界导入走提示词详情，是两个文件）；文件间并行、文件内串行；涉及数据目录让位的用例（如导入）放最后 |
| 打日志 | 用 `e2e-logger.ts` 的 `e2eLog.debug/info/warn/error`（调用方式与前端 logger 一致，自动带 `[E2E w<n>]` 前缀）。**不要**在 e2e 文件里 `console.log` 或另写日志实现。用例分节（`[TEST]` 行）由 fixture 自动记录，spec 不需要也不应该手写 |
| 页面侧诊断 | fixture 已自动采集 webview 控制台消息、失败请求、≥400 响应（`[webview]`/`[pageerror]`/`[req-failed]`/`[http-error]` 前缀写入 paim.log），无需重复采集。失败请求中导航打断的在途请求（`net::ERR_ABORTED`，如用例间复位 reload 时）记 info 级，其余记 error 级 |
| 定位元素 | **一律语义定位**：`getByRole` / `getByLabel` / `getByPlaceholder` / `getByText` / `getByTitle` / `getByAltText`。**图像统一 `getByRole("img")`**（限定某一张时加 `{ name: 文件名 }`；卡片等装饰性缩略图 `alt=""` 属 presentation，不会被命中）——索引状态图标已改为 `role="note"`（`VecStatusIcon`），不再与内容图撞 img 角色。**禁 CSS/XPath 与位置式定位**：`locator("textarea")`、`label[title=…]`、`img[alt=…]`、`page.locator("img").last()` 这类一律改写；确无语义的结构性元素（卡片根、卡片背景图）收进 `e2e-helpers.ts`（`cardById` / `allCards` / `cardImage`），理由写在 helper 注释里，**spec 侧不出现裸选择器**。为定位而给元素补语义时用业务语义名（`aria-label="提示词内容"`），不加 `data-testid` |
| `.first()` / `.nth(n)` | 只允许两类：① 同一语义匹配**必然多条、且顺序本身有含义**——层叠详情的 DOM 顺序（底部原始详情在最前）、同文案堆叠的 toast、多张关联图的格序（第 n 张）、表格列序；② 跨用例残留（helpers 里 `expectToast*` 的 `.first()`）。用例内要写明依据；**不允许兜底式 `.first()`**（拿不准就先给元素补语义名做成唯一匹配） |
| 定位弹窗 | **禁止靠 Tailwind 类名或 z-index 定位**（改样式即断；`z-50` 这种「为了避开 z-130 的 ToastHost」是隐含知识，只能靠注释补）。弹窗统一在根节点加 `role="dialog" aria-modal="true" aria-label="<名称>"`（无障碍本就该有，不是测试钩子）。**作用域由打开动作给出**：`openImageDetail` / `openPromptDetail` 直接返回弹窗 Locator，`closeDetail(detail)` 关它——不要另立「按名字取弹窗」的函数（那会让 spec 多传一个字符串参数、多一个概念） |
| 关闭叠放弹窗 | 层级由**打开顺序**决定（覆盖层 z 栈，见 `开发经验.md` 第 5 节），关闭必须**自顶向下**：先关最后打开的那层，否则它的 ✕ 会被上层遮罩拦下（Playwright 报 `intercepts pointer events`）。相似结果页是页面级单例、点结果后保留，其上的详情必须**先**关：`closeDetail(结果页点开的详情)` → `closeSimilarResult(page)` → `closeDetail(原始详情)` |
| 点击卡片 | **点文字层**（`getByText(卡片内容)`），**不要点缩略图 `<img>`**——img 上方盖着文字覆盖层（MediaCard 的 `absolute inset-0`），点 img 会被命中目标检查拦下并重试至超时；点文字会冒泡到卡片根，同样触发打开详情 |
| 打标签 | 两种提交方式都要能用：回车（Enter 命中高亮 → select，未命中 → submit）与点击（点候选项 → select，详情另有「添加」按钮）。候选下拉是 Teleport + fixed `z-[125]`，**会盖住批量弹窗的「确定」按钮**（预期行为，不改布局），所以批量打标签用 `openBatchAddTagDialog` 打开后，一律用回车或点候选项提交，**不要点「确定」** |
| 进批量模式 | `Ctrl + 点击`卡片（普通点击是打开详情）；可复用 `openBatchAddTagDialog` |
| 断言 toast | 用 `.first()`——同一 worker 里前一用例的同文案 toast 可能未消失，直接断言会严格模式冲突（resolved to 2 elements）；`expectToast`/`expectToastAndDismiss` 内部已处理 |
| 用例间状态复位 | page fixture 已内置：**每个文件的首个用例跳过 reload**（该文件实例刚启动、无残留，且 reload 会打断初始加载的 IPC 请求导致回调失联）；同文件其余用例开始自动 `reload`（上一用例残留的弹窗随之关闭）。用例内不要再自行 `reload`。reload 超时 8s，失败会记 `[diag] 用例间复位 reload 失败` 并走崩溃恢复（reload → goto）——看到该行即说明是页面失联，不是用例步骤的问题。**注意 reload 只重载页面、不清进程内内存状态**（如 SelfHeal 的 checked Set）；需要「进程级重启」清空内存的场景用 `restartApp`，不要用 reload 凑合 |
| 用新定位 API | 先查类型定义。playwright 1.62 已移除 `getByDisplayValue` 等旧 API；e2e 目录已纳入 `pnpm check` 的类型检查（`tsc --noEmit -p e2e`），方法名写错会在 check 时暴露 |
| 上传/引用文件 | mock 图与数据目录内文件都用 `writePng` **现写一份**（每文件实例独立目录；导入会让数据目录改名，不假设旧文件仍在）。`writePng` 保证**每次内容唯一**（序号 + 时间 + 随机三重混合；只靠毫秒时间戳会在同毫秒撞车）并在连续写出相同内容时直接抛错 —— 应用按 MD5 去重，同内容的「一批多张」只会入库一条；`uploadImageWithPrompt` 每次上传前都覆写 mock 内容正是为了绕开这条去重 |
| 文件选择 | 复用 `select_images` 测试缝（`launchApp` 已把 mock 路径写入实例环境）；替换图像等单选场景需自行校验返回数量 |
| 多窗口 | 全屏查看器是**独立窗口**（`image-fullscreen`），其 url 与主窗口相同（同一份 index.html）——找页面必须按窗口 label 区分（`findPageByWindowLabel`），不能按 url；「隐藏复用」类窗口的关闭断言走 `e2e_is_window_visible` 测试缝（页面侧 `document.visibilityState` 不变） |

## 失败排查（按此顺序，agent 可直接执行）

1. **看 `paim.log`**：多 worker/多文件实例的行由 `[E2E w<n>-<序号>]` 前缀区分归属，按时间顺序读失败用例所在实例的行。
   - `[connect]` 行（fixture 连上应用，含尝试次数）是排查测试超时的边界标记：**超时且无该行** → 应用启动/CDP 未就绪（往 webview 启动方向查）；**有该行** → 应用正常，问题在用例步骤本身（结合 `[step]` 行定位到具体步骤）。尝试次数也直观反映应用启动耗时。
   - `[diag]` 行：helper 断言失败时自动 dump 的现场（当前 toast 文本 + 页面可见文本快照），用于区分「元素没渲染」还是「页面已销毁」等环境问题。
   - `[TEST]` 行：用例分节（`▶` 开始 / `✓`、`✗` 结束，失败行带原因首行）。日志级别需为 `info` 或更低才会写入；按 `[TEST]` 找到失败用例的区间，区间内的行（含 `[step]`）即该用例的现场。
2. **全量跑失败时，先单跑失败文件再下结论**：
   - `pnpm e2e .\e2e\<失败的 spec 文件>`（或 `--grep <用例名>` 单用例）；
   - **单跑通过 → 判定为并行环境相关的偶发失败**（多 worker = 多个 WebView2 实例并行，资源压力下偶发页面销毁/重建，如 2026-09-09 的 05 用例 5），**不算回归：不追查、不改代码**，重跑全量确认即可；
   - **单跑也失败 → 真失败**，按上面的 `[connect]`/`[step]`/`[diag]` 行定位修复。
   - agent 提示：遇到「全量失败但单跑通过」不要试图修用例或应用代码；如需向用户汇报，说明是环境偶发并给出重跑建议即可。
3. **收尾报错（用例全绿但 exit 1）**：输出形如 `Failed worker ran N tests: … at e2e-helpers.ts:…` +
   `1 error was not a part of any test`，用例清单**与该 worker 跑过的文件完全吻合**——那不是用例失败，
   是 teardown（清理数据目录）报错。查 `paim.log`：看该 worker 最后一个实例有没有 `[app] 进程退出` 行、
   以及 `[cleanup]` / `[global-setup]` 前缀的行；根因、顺序契约与兜底策略见 [lessons.md](./lessons.md) 第 21 节。
4. **「一批 N 张只入库 / 只关联了更少」**：先怀疑 mock 图内容相同 —— 应用按 MD5 去重（同内容复用一条记录），
   `paim.log` 里 `PagedBlocks:image] total 更新` 的增量也会比预期少；注意 `total` 是**同一实例**的累计值，
   同文件上一个用例留下的图会让它看起来「正常」。`writePng` 现已保证每次内容唯一并在连续重复时直接抛错，
   所以这类失败要么是新造的 helper 自己写了固定内容，要么是绕过 `writePng` 复用了旧文件；
   根因与量化证据见 [lessons.md](./lessons.md) 第 27 节。
