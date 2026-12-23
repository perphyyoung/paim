# 变更日志

按版本记录重要的改动（架构/重构/修复）。日常环境要点与踩坑见 [AGENTS.md](AGENTS.md)。

## doing

- 分栏源码点击定位预览（对称于预览卡片定位源码）：点击引用占位符滚到对应预览卡片并短暂描边，live region 播报。
- 分栏双向滚动同步：滚动源码或预览任一栏，另一栏按内容对应位置跟随；块级锚点由渲染器输出源码行号，拖拽排序与程序化定位不触发同步。
- 分栏任意行点击定位：源码点任意行 → 预览对应块描边定位；预览点任意块 → 源码对应行高亮定位（不改选区、不抢焦点，live region 播报）。

## v0.6.9

- 笔记重复引用加「重复 n/m」文字角标：按 kind+id 聚合次数，单次引用不显示。
- 笔记卡片打开详情以正文引用顺序为快照（保留重复），图像 / 提示词对称支持按位置翻页；`useDetailSnapshot` 改以 0-based 位置为主键。
- 修复笔记打开的嵌套详情方向键失效：`overlayOpen` 改按 z 栈判断是否有高于自己的层，栈顶详情不再误停自己胶囊。
- NotePage 挂载页面级相似结果页：笔记详情里的相似度入口可打开结果页，`sourceKind` 取查询源动态值。
- 笔记图像双击直接进入全屏查看：以正文图像引用顺序为快照（保留重复），起始位置为双击那张的 occurrence。
- 笔记源码 / 分栏左侧显示物理行号：按 `\n` 计数，软换行不增号，空行占号。
- 笔记源码区行操作快捷键对齐 dnote：Alt+↑/↓ 移动行、Ctrl/Cmd+D 删行，进撤销栈，组字中放行。
- 修复长笔记撑出整页滚动条：预览内容固定容器高度，滚动只留在预览区内。

## v0.6.8

- 下线详情页向量状态徽标，相似度检索入口按源是否已有向量门控；关联提示词 / 关联图投影补 `has_vec`。
- 相似度入口收为共享组件：可点态靛蓝实心 + 白图标，禁用态灰底虚线 + 斜杠；e2e 18 同步校验 title 语义。
- 抽出 HelpPopoverShell；相似结果页非查询源说明移入右上帮助浮层。
- 相似结果页查询源提到首行，按图像蓝 / 提示词紫的域色 chip 显示。
- 抽出 CloseButton，统一各弹窗 / 面板右上关闭 ✕ 的无边框灰字样式、语义与焦点反馈；PanelShell 关闭钮移入面板内。
- 左侧栏刷新缓存 / 主页卡片信息开关从底部工具组移到顶部导航与底部工具组之间。
- 相似度设置页精简常驻信息，附加说明移入右上帮助浮层；索引进度改全局任务弹窗，可暂停 / 恢复、取消并最小化到右下悬浮条。
- 卡片悬停原图预览重构为通用 `cardHoverPreview` / `CardHoverPreviewLayer`，旧偏好键只读兼容；相似结果页左栏图像卡悬停也可预览。

## v0.6.7

- 新增快捷标签：普通标签快捷入口，各域最多 10 个；详情页与批量添加标签弹窗只点击添加，不提供修改；移除须确认。

## v0.6.6

- 托盘左键复用 dnote 的失焦时间判定：后台 / 最小化 / 托盘中一次点击唤起并置前，前台一次点击收回托盘。

## v0.6.5

- 详情页切换收藏 / 安全后方向键仍可导航；文本编辑态才停用导航，并补齐焦点可见样式。

## v0.6.3

- 主页拖拽 / 批量加标签统一失效本侧详情标签缓存与对侧详情快照，重开同侧详情能看到新标签。
- 批量操作栏按选择 / 常规 / 危险 / 退出分组，添加标签、切换收藏、删除使用不同动作层级样式。
- 统计弹窗重做视觉层级：三域汇总卡、语义化表格、窄容器卡片化与键盘滚动。
- 统计弹窗新增笔记统计区：总数、回收站、有图像 / 提示词引用、无引用；引用目标按 redirect 解析到未删除实体。
- 统计弹窗宽屏按三列栅格对齐：笔记统计表单列占一列，主统计表占两列并居中。
- 笔记搜索改为覆盖式命中面板：限制卡片数量，点击后在目标标题或正文定位并临时高亮；主列表不再内联高亮。
- 笔记搜索面板改为顶部固定、两列命中卡片，标题与快捷键副标题同行显示。
- 搜索命中卡片的正文片段固定三行渲染，命中行居中，首尾不足时补空行。
- 笔记搜索面板内搜索说明改为原地渲染，避免 body 层级被原生 dialog top layer 盖住。
- 修复主页搜索说明因 Boolean prop 默认值错误而留在 `#app` 内、被标签 / 卡片遮挡的问题。
- 图像 / 提示词 / 笔记搜索共用最近 10 个搜索词，支持回填、单条删除与全部清空。
- 笔记搜索面板进入即展开最近词；历史列表滚动与背后的笔记预览隔离。
- 最近搜索词连续输入时合并前缀为最长词，并去抖落盘。
- 输入法组合中间态不搜索、不写历史，只在组合结束时保存最终词；确认 Enter 用 timeStamp 窗口兜底，不用已弃用 keyCode。

## v0.6.2

- 修复提示词关联图像拖拽排序：软删图像不再参与可见集合校验与排序，失败时写日志并从后端回滚。
- 笔记插入引用只留必要空行：块内段间一个空行，块与相邻正文之间一个空行，不再累积多余空行。
- 笔记引用选择器的提示词页签改为两列卡片，左侧显示对应提示词首图缩略图。
- 图像选择界面与笔记引用选择器共用实体选择器外壳和查询状态，两个页签统一支持搜索 / 标签 / 排序；切换页签时按域重置筛选。
- 缩略图自愈仅保留在图像主页；提示词主页、选择界面与按需解析都改为只读，缺图显示占位。
- 笔记引用选择器 z-index 回归基础弹层，与图像选择界面保持一致；图像 / 提示词页签都明确最多展示前 100 条。
- 笔记插入引用后，源码滚动到 caret 底部，Markdown 预览按新插入块底边对齐，确保引用卡片完整可见。
- 笔记引用排序：预览中的图像 / 提示词卡片支持拖拽与键盘换位，按 occurrence 改写占位符顺序并自动保存。
- 分栏中点击引用卡片会在源码中选中对应占位符并滚动到可见位置，其他视图不启用该反馈。
- 笔记编辑支持撤销 / 重做各 10 步：连续输入合并，插入引用 / 排序 / 图像高度为单步，Ctrl+Y 重做。
- 坏引用占位符统一为红色下划线，源码与预览同一口径；只识别 `paim:image` / `paim:prompt`，可提示缺左 / 右中括号等错误原因。
- 源码区的图像 / 提示词占位符按类型着色，坏引用红色标记。

## v0.6.0

### 新增：笔记主页（note）

- 新增 `/notes` 主页：左侧标题列表 + 右侧 Markdown 详情，进入后自动打开第一篇；支持源码 / 分栏 / 预览、添加引用、收藏、删除、搜索、排序与回收站。
- 标题必填；标题 / 正文改动后 600ms 自动保存，去掉保存 / 取消按钮与未保存确认；状态栏固定在正文下方。
- 新增图像 / 提示词占位符引用：图像渲染为贴合单图的原图卡片，同一批图像空格分隔、并排展示并自动换行；图像可带 `?h=<px>` 调整高度，同行图像共享高度；提示词渲染为含标题和正文的卡片；入口改为右上图标按钮，正文不跳转；保存后由后端重建引用关系表。
- 新增 `notes` 与 `entity_redirects` 表；图像替换 / 提示词合并后的旧引用按 redirect 解析到新实体。
- 新增 `features/note/`（Markdown 渲染、引用选择器、占位符工具）与 `views/NotePage.vue`；插入引用后草稿预览立即渲染，无需等待保存。
- PM 备份导入清空笔记与引用表；paim 全量备份 `dataVersion` 升至 4（旧包由 `db::init` 补空表）。
- 笔记主页左侧称「笔记列表」，右侧称「笔记详情」；列表项只保留复选框、首图、标题、星标，引用统计与更新时间移到笔记详情底部状态栏右侧。
- 笔记列表可向左收起；收起后只显示首图，悬停首图显示标题，批量选择自动退出，展开 / 收起状态随偏好持久化。
- 笔记排序从顶部工具栏移到笔记列表工具栏，收起态隐藏。
- 笔记新建入口统一为笔记列表底部居中的圆形半透明悬浮按钮；展开态和收起态都只显示 `+`，悬停提示「新建笔记」，不随列表滚动；新建后自动聚焦标题。
- 笔记详情正文区占满可用宽高，四周不留外层空白；分栏左右等宽，中间只用一条竖线分隔。
- Markdown 预览中的连续图像引用水平居中，图像间距收紧为 0.25em；正文文字与提示词引用保持原布局。
- 笔记编辑视图默认分栏，用户切换后写入 `notes.edit_view`，按条目持久化；完整备份数据版本升至 v5。
- 备注字段 `remark` 与笔记实体 `note` 完成命名拆分；旧表 / 列 / ID 自动迁移，完整备份数据版本升至 v6。
- 笔记列表支持批量删除到回收站：确认后批量软删，当前笔记被删时清空详情，回收站可恢复。
- 笔记主页 `Ctrl/Cmd+A` 按焦点分发：非文本区域全选当前筛选结果，Markdown 预览内只选预览文本，标题 / 正文 / 搜索框内保留原生全选。
- 详情 / 设置 / 菜单等阻塞浮层打开时，主页快捷键暂停，不再全选后台卡片或笔记。
- `Ctrl/Cmd+P` / `Ctrl/Cmd+I` / `Ctrl/Cmd+N` 改为应用内全局主页切换，阻止打印预览 / 新窗口；可收起详情 / 设置等可导航浮层，确认框等未完成界面仍暂停并提示；离开笔记页前先保存草稿。
- 文档：项目架构、通用语言、README Schema / 使用、docs/e2e测试（35 / 36 / 37）。
- 验证：Rust 单测（`note_service` 8 条）、前端单测（占位符 / 插入 / 标题回退）、e2e 35 / 36 / 37。

### 改进：提示词详情导入图像继承安全评级

- 「从外界导入图像」与「从图像选择界面导入」新增关联的图像，安全评级同步为当前提示词的安全评级，并固定追加到关联图像末尾；已关联图像不被覆盖。
- 导入后自动滚动到新图；导入关系与安全评级在同一事务内写入，避免只关联不同步。

### 改进：向量失效确认按钮使用警告色

- 提示词实质修改且会导致向量失效时，确认弹窗的「保存」按钮改为琥珀警告色，文案继续说明需要重新索引；破坏性确认仍用红色。
- 已索引提示词参与合并时，同样弹琥珀警告确认；合并结果不继承向量，需重新增量索引。

## v0.4.0

### 新增：相似度检索（图搜图 / 文搜文 / 跨模态合并结果页）

- 向量来自外部本地 embedding 服务（llama.cpp `--embeddings --pooling last`），图像与提示词分别存 `images.vec` / `prompts.vec`（f32 LE、写入前 L2 归一化，点积即余弦），**不建新表、不存模型指纹**：换模型或改预处理规则后在设置页点「全量重建」即可。
- 设置页新增「相似度」分组：服务地址 + 连通性测试 + 索引并发（两类共用）；「图像相似度」「提示词相似度」各一个开关与一个索引面板（增量索引 / 全量重建 / 清空 + 进度与上次摘要），两条索引互不影响（各自的重入保护与进度事件）。
- 图像入库前统一预处理为「JPEG + 长边 1024」：服务端图像解码器不认 webp，直喂会被静默丢成「假图」（向量与画面无关）。提示词只算 `content` 的向量；保存时内容变化会把该行 `vec` 置 NULL，交给「增量索引」补算。
- 详情弹窗新增右键入口「搜索相似的图像和提示词」（图像详情右键图像区、提示词详情非编辑态右键内容），打开**合并结果页**：首行是查询源（提示词源显示内容；图像源有关联提示词时优先显示提示词内容，否则显示文件名），下面左栏「相似图像」、右栏「相似提示词」，两栏的条数 / 阈值 / 重置 / 重查与 loading、空、错态互相独立；结果卡片与主页同形（背景图 + 相似度 + 名称，提示词另有内容摘要），点击结果同侧跳该详情、跨模态叠加打开另一类详情。
- 后端检索命令 `similar_images` / `similar_prompts` 都接受 `source = Image | Prompt`：两条查询共用同一个查询向量（该模型是联合空间，跨模态可直接比余弦），只排除源自身那一侧。
- 修复：e2e 假 embedding（`MockEmbedder`）此前的取值区间是 `[-0.5, 0)`（均值 -0.25），任意两条伪向量的余弦恒为 ~0.75，会冒充「相似」让阈值判定类用例失真；改为零均值噪声 + 0.1 的各向异性基线（任意两条 ≈0.1，恒正且远低于默认阈值 0.5），并加断言锁住该性质。

验证：`cargo test`、`pnpm check`、`pnpm test:ui`、`pnpm e2e`（29 项通过，含新增 `e2e/11` 覆盖两个入口、两栏独立重查与跨模态跳转）。

## v0.2.19

### 新增：添加标签入口支持标签自动完成（对齐 pm）

- 覆盖全部三处输入入口：图像详情 / 提示词详情的标签输入框、主页批量添加标签弹窗（`BatchActionBar`）。
- 候选**不区分域**：图像域 + 提示词域标签合并去重后作为同一份候选（对齐 pm 行为）。新增模块级单例候选仓库 `src/features/tag/useTagCandidates.ts`（`mergeTagNames` / `ensureTagCandidates` / `addTagName` / `invalidateTagCandidates`）：主页 `loadTagFilter` 后并入本域数据零额外请求，缺失域按需惰性拉取（Promise 去重防并发），两域合并后按 `localeCompare("zh")` 升序；添加成功本地补名，标签管理保存 / 数据导入后整体失效。
- 新增 `TagAutocompleteInput.vue`：下拉 `Teleport` 到 body + `fixed` 定位（z-[125]，规避弹窗 overflow 裁剪）；前缀匹配（大小写不敏感）+ 匹配片段加粗；↑↓ 导航（高亮滚动跟随）、Enter 命中候选即提交、未命中提交原输入、Esc 仅关下拉并阻断冒泡（不连带关详情）；blur 延迟 200ms + 复核焦点；候选项 `mousedown.prevent` 防 blur 抢先。输入值以组件内部镜像 ref 驱动（props 回传有重渲染延迟，直接依赖会首字符丢候选——排查修复过）。
- 候选不再排除当前条目已有标签（`TagAutocompleteInput` 的 `exclude` prop 已移除）：重复标签统一走「已存在」前置拦截——详情按本地 `tags` 快照、批量按主页 `tagNames` 映射预检，命中则 `warning「标签「x」已存在」` 且**不发命令、输入保留**（此前后端 `INSERT OR IGNORE` 恒返回 1 条，toast 报成功但界面无变化，且会空刷 `updated_at`）。批量部分命中时只对缺失子集提交，提示「已为 X 个添加，Y 个已存在」；全部命中视为未成功，弹窗保持打开便于改名。`BatchActionBar` 新增可选 `suggestions` prop，通用组件不依赖业务；选中候选填入即提交，失败弹窗保持打开。详情侧判定用 `Set` 成员判断（`ownedNames`，随 tags 变化重建一次），提交前一次判定即决定拦截或直接合并，不再逐个比对。`useTagAdd` / `useBatchTagAdd` / `useTagDragToCard` 添加成功后候选即时补名。缓存与加载路径详见 `缓存及加载优化设计.md` §1.5。

### 重构：标签测试迁移

- 标签用例从 `image_service.test.rs` / `prompt_service.test.rs` 迁至新建 `domain/tag_service.test.rs`（拒绝缺失实体、批量整批回滚、updated_at 刷新），并新增 count / tags_map 忽略回收站条目的用例。

### 重构：标签命令图像域/提示词域合一

- 背景：写侧（标签管理）早已按 `TagDomain` 参数化统一，读侧仍散落在 `commands/image.rs` / `commands/prompt.rs` 手写 SQL，导致 `list_all_image_tags`（无 count）与 `get_prompt_tag_data`（groups + tags + count）命名/结构不对称，类型长出 `ImageTag` / `PromptTagItem` / `TagItem` 三套，前端两主页取数方式也不同构（图像侧前端自算计数）。
- 后端：新增 `domain/tag_service.rs`（`load_tag_data` / `load_tags_map` / `load_item_tags` / `add_tag` / `batch_add_tag` / `remove_tag`，按域参数化）与 `commands/tag.rs`（14 条命令统一带 `domain: TagDomain`）；`domain/tag_manager.rs` 的 `TagManagerData` 改名 `TagData`、`load_manager_data` 改名 `load_tag_data`（筛选区与标签管理页共用），新增 `TagLite`。删除 `commands/image_tag.rs`、`commands/prompt_tag.rs` 及两 service 中的重复实现与旧类型。命令数 24 → 14。
- 计数语义统一：`TagItem.count` 改为只统计未删除实体（`LEFT JOIN` 实体表并带 `is_deleted = 0`），回收站条目不再计入角标；前端 `ImagePage` 删除自算 `tagCounts`，改为直接取后端 count，与提示词主页同构。
- 前端：两主页、两个详情弹窗、`ImagePickerModal`、`TagManagerModal`、`useTagAdd` / `useBatchTagAdd` / `useTagDragToCard` / `detailCache` 全量改用合一命令与 `TagItem` / `TagLite` 类型（bindings 需 `pnpm check` 重生）。

## v0.2.18

### 新增：paim 自有全量备份导出/导入

- 备份包结构（对齐 pm）：`manifest.json + database/paim.db + files/images/**`；缩略图不导出，导入端重建。
- 后端：新增 `domain/paim_backup_service.rs(+test)` 与 `commands/paim_backup.rs`（`inspect/export/import_paim_backup` 三命令）。导出用 `VACUUM INTO` 生成库快照（原子、自动合并 WAL，不断库）+ 图像目录复制 + ZipWriter 压缩；导入与 pm 同构——内存占位连接换绑 → 数据目录整目录让位（`paim-data_{时间戳}`）→ 解包换库文件 → `db::init` 重开（自动迁移旧版本备份）→ 重建缩略图 → 失败自动回滚。校验：manifest 存在、`appName == "paim"`、`dataVersion ≤ 1`。
- 重构：ZIP 条目读取/安全路径/临时目录/递归复制/`open_app_db` 等从 `pm_backup_service` 抽到 `domain/backup_common.rs`，pm 与 paim 备份服务共用。备份对外类型同轨合一：`BackupInfo`/`BackupExportSummary`/`BackupImportSummary`/`BackupProgress`（事件统一为 `backup-progress`），净减 3 个重复类型；`BackupManifest`/校验规则保持各自独立（appName 区分来源）。pm 概览补 `trashed_prompt_count`。
- 导入入口合一：后端 `detect_app` 按 manifest appName 探测来源（`paim`/`pm`）分发，命令合并为 `inspect_backup`/`import_backup`/`export_backup` 三条（`BackupInfo` 增 `app` 字段）；前端两套导入流程合并为一按钮一确认一弹窗，确认文案标注识别出的来源。
- 测试：`paim_backup_service.test.rs` 覆盖导出→恢复往返（逐表一致、图像文件落位、包内条目齐备）、manifest 校验（appName/版本）、缺库文件报错。
- 压缩体验优化：压缩阶段逐条目量化进度（80→99，含文件名 detail）；jpg/jpeg/png/webp/gif 按 Stored 直存（deflate 对已压缩格式收益 <1% 却耗 CPU），manifest/db 维持 deflate；大文件改 BufReader 流式写入避免整读进内存。

## v0.2.17

### 新增：侧栏「统计」弹窗（对齐 pm 统计页）

- 入口：左侧栏底部按钮组新增「统计」（柱状图图标，位于「刷新缓存」上方），点击弹出全局统计弹窗，每次打开实时查询（与 pm 行为一致，无缓存）。
- 内容：左右两栏各 6 项，与 pm 统计弹窗一一对应——提示词（总数/已删除/已收藏/含图像/标签组数/标签总数）、图像（总数/已删除/已收藏/有引用/标签组数/标签总数）。
- 口径与 pm 一致：已收藏只数在册项；「含图像」= 有关联图像（且图像未删除）的活跃提示词；「有引用」= 被活跃提示词关联的未删除图像（EXISTS 双向过滤回收站）。两处刻意差异：paim 无全局安全模式，不做 `isSafeOnly` 过滤；标签总数按 `COUNT(*)` 含未分组标签（pm 只数组内标签）。
- 后端：新增 `domain/statistics_service.rs(+test)`（SQL 聚合 + EXISTS，12 项一次返回）与 `commands/stats.rs::get_statistics`，`lib.rs` 注册；`bindings.ts` 由 `pnpm check` 重生。
- 前端：新增 `src/components/StatsModal.vue`（Teleport 弹窗，关闭按钮 + 点遮罩关闭，风格对齐 ConfirmDialog）；`App.vue` 侧栏加按钮与开关。
- 测试：`statistics_service` 单测覆盖 12 项口径（回收站收藏不计、双向引用过滤、未分组标签计入）与空库全 0。

### 新增：侧栏「信息」卡片信息开关（对齐 pm）

- 入口：左侧栏底部按钮组「刷新缓存」与「统计」之间新增信息按钮（眼睛图标）。显示态常态灰色，隐藏态加深底色，title 动态「显示/隐藏卡片信息」。
- 行为与 pm 一致：关闭后卡片仅剩背景图/占位图与悬浮按钮行，隐藏 row2 内容预览、row3 标签、row4 排序字段；row1 悬浮按钮保留。
- 状态：新增 `src/utils/cardInfo.ts`——模块级 ref + localStorage `cardInfoVisible`（默认显示），提示词页/图像页/侧栏全局共享，KeepAlive 切页即时同步。
- 刻意差异：pm 用 `Ctrl+I`，与 paim 的「切换图像页」冲突，改用 `Alt+I`（App.vue 全局监听，侧栏按钮 title 同步标注）。

## v0.2.16

### 修复：提示词/图像主页按更新时间排序错乱

- 现象：提示词主页「更新时间」排序结果与实际不符——默认「最新在前」时反而把 4 月老数据排在 9 月新数据之前。卡片显示的时间是对的，但顺序错。
- 根因：`updated_at` 在库里并存两种格式——paim 原生/pm 新版为 ISO 8601 UTC（`2026-09-08T04:13:54.348Z`），pm 早期备份为本地斜杠（`2026/4/15 22:40:24`）。排序比较（`list_prompts` 的 `ORDER BY updated_at` 与前端 `localeCompare`）都是字符串序，而 `'-'`(45) < `'/'`(47)，两类数据被切成两个互不可比区间，跨格式排序即错乱。
- 后端（治本）：导入时把 `prompts`/`images` 的 `created_at`/`updated_at`/`deleted_at` 经 `normalize_ts` 统一规整为 ISO 8601 UTC（斜杠本地时间按本地墙钟转 UTC，显示时间不变；ISO 原样规整为 `Z` 毫秒格式），不再整表 `INSERT...SELECT` 原样搬入。导入后库内时间字段格式一致，SQL `ORDER BY` 与前端的字符串/时间戳排序都正确。时间规整函数下沉到 `infra/time.rs`（纯函数，供各处复用）。`deleted_at` 同样规整：两个回收站列表（`ORDER BY deleted_at DESC`）依赖它排序。
- 前端（加固）：时间类排序统一改用 `utils/date.ts::toTimestamp`（转数值时间戳比较，跨格式正确）：`PromptPage.vue`、`ImagePage.vue`（updatedAt/createdAt）、`ImagePickerModal.vue`（updatedAt/createdAt）三处，杜绝未来再混入非规范格式时复发。其余排序依据（title/fileName 字符串、fileSize/width/height 数值、标签 name/sort_order/count）与时间格式无关，无影响。
- 测试：`infra/time.test.rs` 新增 `normalize_ts_canonicalizes_iso_and_slash`（ISO 原样规整、斜杠转合法 RFC3339 且以 `Z` 结尾、无法识别保留原值）；`pm_backup_service.test.rs` 种子数据的回收站 `deleted_at` 改为斜杠格式，集成断言导入后被规整为 ISO。

### 修复：软删除/恢复提示词或图像时刷新关联对方 updated_at

- 现状：`purge`/`empty_trash`（级联解绑）已刷关联对方 `updated_at`，但软删除与恢复路径漏了。而回收站中的提示词/图像会从对方的关联列表消失（`is_deleted` 过滤），语义同为隐式解绑/重挂，对方的「更新时间」排序应感知。
- 改动（单事务 + 子查询，软删除不清 relation 行故无需先收集 id）：
  - `prompt_service::remove`/`restore`：刷关联图像 `WHERE id IN (SELECT image_id FROM prompt_image_relations WHERE prompt_id=?)`；
  - `prompt_service::restore_all`：先刷后恢复——只刷「回收站提示词的关联图像」，避免恢复后无法区分刚恢复者而误刷无关图像；
  - `image_service::soft_delete`/`restore`/`restore_all`：镜像对称。
- 前端无需改动：删/恢复/清空各入口已 `markPageStale` 对侧页面。
- 测试：两侧各新增 `soft_delete_restore_restore_all_touch_related_prompts(/images)`，覆盖软删/恢复刷新 + `restore_all` 不误刷在册关联。

## v0.2.15

### 重构：后端目录即层名

- 删除混排的 `src-tauri/src/features/`（命令层与领域层同目录）与 `features.rs`，改为三个顶层目录：
  - `commands/`（order 2）：`prompt.rs`(+test)、`image.rs`、`prompt_tag.rs`、`image_tag.rs`、`pm_backup.rs`；
  - `domain/`（order 1）：`prompt_service.rs`(+test)、`image_service.rs`(+test)、`image_ops.rs`、`thumbnail_service.rs`(+test)、`tag_manager.rs`、`pm_backup_service.rs`(+test)；
  - `infra/`（order 0）：`db.rs`(+test)、`error.rs`、`logging.rs`、`text_utils.rs`(+test)。
- 层模块声明放在同名的 `commands.rs` / `domain.rs` / `infra.rs`（不用 mod.rs），`lib.rs` 只声明这三个模块。
- 业务切片不再靠后端目录体现，改由文件前缀承担（`prompt` / `image` / `tag` / `pm_backup`）；前端仍是 `src/features/<切片>/`。
- `.sentrux/rules.toml` 三条 glob 简化为整目录匹配（`infra/**`、`domain/**`、`commands/**`）：新文件放错目录会被 `sentrux check .` 拦下；同时修掉此前 `features/prompt.test.rs` 不属于任何层的漏网。
- 影响面：约 107 处 `features::` 引用改为 `commands::` / `domain::`，`crate::{db,error,logging,text_utils}` 改为 `crate::infra::*`；命令函数名不变，`src/bindings.ts` 无变化，前端零改动。
- 验证：`pnpm check` 通过；`pnpm test` 通过；`sentrux check .` 全部规则通过。

### 修复：详情弹窗「未改动也写库」

- 现象：详情弹窗进入编辑态后未改动直接保存，仍会写库；`prompts` 列表按 `updated_at DESC` 排序，导致该记录被顶到最前。
- 前端：`PromptDetailModal.vue` / `ImageDetailModal.vue` 的 `saveFields()` 做**逐字段**脏检查（标题/内容/文件名按 trim 后比对），只把真正变化的字段传给后端，未变化的传 `null`；全部未变则直接退出编辑态并提示「没有改动」，不发起命令。非空校验也保留在前端（标题/内容/文件名必填）。
- 后端：`prompt_service::update_detail` 与 `image_service::update_detail` 只按传入的 `Some` 字段拼**一条** UPDATE，未传的字段不动；去掉了「先读当前行再逐字段比较」的逻辑与后端非空校验，改为「前端判定、后端直写」。全部字段传 `None` 时不写库、`updated_at` 不变。
  - `Some("")` 表示显式清空（翻译/备注允许），与「不更新」的 `None` 语义区分；因此前端判定必须用 `=== null`，不能用真值判断，否则清空备注会被误判为无改动。
- 净效果：提示词空保存 0 次写、0 次读；改动 1 个字段由 5 次 UPDATE 降为 1 次 UPDATE + 1 次回读（省掉比较用的预读）。
- 测试：`prompt_service.test.rs` 以 `update_detail_only_writes_provided_fields`（只传标题则其余字段不变）与 `update_detail_all_none_does_not_write`（全 `None` 不刷新 `updated_at`）取代原 `update_detail_no_change_does_not_write`；删除依赖后端校验的 `update_detail_rejects_empty_title_and_content` 与 `update_detail_rejects_empty_file_name`。

### 优化：详情弹窗切换不再重复读库

- 现象：切换提示词详情条目时，左栏关联图像每次都重新读库；后端取关联数据还在循环里逐条查标签，关联 N 项就是 N+1 次查询。
- 前端：新增实体级缓存 `features/prompt/api/relatedImagesCache.ts`（关联图像）与 `features/image/api/detailCache.ts`（关联提示词 / 原图路径 / 标签），挂在模块作用域——详情弹窗被父级 `v-if` 强制卸载，组件内 ref 存不住。命中缓存直接渲染、不进 loading；切换后预取相邻项，连续翻页几乎全命中。失效只在数据真的变化时做：关联增删、设为首图、替换图像、标签增删、安全评级联动。
- 后端：`prompt_service::list_related_images` 与 `image_service::list_related_prompts` 把标签查询移出循环，统一走 `domain/tag_manager.rs::tags_by_owner`（一次 `IN (...)` 批量查后按 id 分组回填，N+1 条 SQL 降为 2 条）；`get_image_related_prompts` 的查询逻辑随之从命令层下沉到领域层，命令层只留薄壳。
- `list_related_images` 拆出 `list_related_images_with`（数据目录由调用方注入），便于脱离 Tauri 单测。
- 前端两处缓存逻辑抽成 `src/utils/entityCache.ts` 的 `createEntityCache` 工厂（模块级 Map + in-flight 去重），`relatedImagesCache` 与 `detailCache` 的三个缓存只是一行实例化。
- 测试：两侧各补一条「多项关联 + 不同标签」用例，断言标签按名称升序且归属各自条目、不串到邻居。

## v0.2.14

架构规范专项：引入分层规则与结构检查，清理既有违例。

### 新增

- 分层规则 [`.sentrux/rules.toml`](.sentrux/rules.toml)：Rust 三层（infra / domain / commands）+ Web 五层（bindings / shared / features / views / app）+ e2e，共 8 个 order；另设 3 条点名禁令：`components/** ✗ features/**`、`bindings.ts ✗ src/**`、`src/** ✗ e2e/**`。由 `sentrux check .` 强制执行。
- `项目架构.md`：目录结构、分层与依赖方向、关键链路与质量门的说明入口。

### 重构与修复

- **前端分层归位**（原违例：共享层依赖业务切片）
  - `useThumbnailSelfHeal` 从 `src/components/` 移入 `src/features/image/`（业务行为回到业务切片）；
  - `TagChip`（纯 props 标签胶囊）与 `CardTagRow`（string 标签截断行）上移 `src/components/`，解掉 `MediaCard.vue → features/image/components` 的反向依赖。

- **后端抽出 `features/image_ops.rs`**：`open_image` 解码、`make_center_thumb`（200×200 居中裁剪）、`THUMB_SIZE`。
  - 消除 `image` 同名歧义造成的**假环**：外部图像处理 crate `image` 与本地命令模块 `features::image` 同名，sentrux 将 `thumbnail_service.rs` 的 `image::open` 按名归并成对本地 `image.rs` 的依赖，凭空造出 `image.rs ↔ image_service.rs ↔ thumbnail_service.rs` 回边。源码核实三文件间本无回边。
  - 全项目对 `image::` 的调用收拢为唯一入口；顺带实现**缩略图职责单源化**——此前 `image_service`（导入时内联生成）与 `thumbnail_service`（重建/补缺）各有一份裁剪实现，现共用 `image_ops`；`pm_backup_service → thumbnail_service::rebuild_all` 保持单向合法。

### 结果

- `sentrux check .` 全部规则通过，无遗留待办。

### 遗留约定

- 外部 crate `image` 与本地模块 `commands::image` 同名（重构后路径，当时为 `features::image`）：任何图像处理调用统一经 `domain/image_ops.rs`，不要在其它模块直接写 `image::`，以免再次触发同名歧义误判。
