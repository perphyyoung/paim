# todo

本文件仅供临时性的进度追踪，其它文件不得引用。

## memo（备忘录）主页

### 已定

- memo = 备忘录。note = 备注列。不复用。英文 `memo`。
- 第三主页。路由 `/memos`。侧栏 label「备忘录」。
- 布局：左侧标题列表（行），右侧详情。非卡片网格。非弹窗详情。
- 正文：Markdown。存 `content_md`。初期渲染，后期可扩展。
- 引用：Markdown 占位符。图像 `![](paim-img:<id>)`。提示词 `[标题](paim-prompt:<id>)`。
- 占位符定稿：`paim-img:<id>`（图像）/ `paim-prompt:<id>`（提示词）。
- 保存时解析占位符，重建 `memo_image_relations` / `memo_prompt_relations`。关系表用于计数、反查。
- 多条引用。memo → 图像/提示词。初期单向。只引用已有实体，不新上传。
- 并排图：MVP 不做。初期只单图。后期扩展（同段多图/自定义容器）。
- 表：`memos`（content_md、plain_text、软删、收藏）、两张关系表。FK CASCADE。sort_order。
- blocks JSON 方案废弃。块类型不存。
- 后端：`domain/memo_service.rs`(+test)、`commands/memo.rs`、`lib.rs` 注册。
- 命令：list page / list ids / trash / get / create / update / delete / restore / purge / restore_all / empty_trash / batch fav。
- 前端：`views/MemoPage.vue`（左列表右详情）、`features/memo/components/{MemoMarkdownView,MemoEditor,MemoReferencePicker}.vue`。
- 复用：usePagedBlocks（列表分页）、SearchBar、SortGroup、TrashOverlay、BatchActionBar、NestedDetailSlots、useDetailSearch、ConfirmDialog。
- 列表行：标题 + 摘要 + 引用计数。详情：标题 + Markdown + 编辑/保存。
- 编辑：Markdown textarea + 预览。引用选择器插入占位符到光标。
- 阅读：`paim-img` 显示图，点击 nested 图像详情。`paim-prompt` 点击 nested 提示词详情。软删目标置灰。
- 引用解析：独立 redirect 表 `entity_redirects`（from_kind / from_id / to_kind / to_id）。图像替换、提示词合并都写入。
- 解析顺序：活 id 优先 → 跟 redirect 到最新活实体 → 无活实体置灰。不改 Markdown，不改关系表 raw id。
- 提示词侧是合并（新建 C，软删 A/B），不是替换；同 redirect 处理。
- Markdown 渲染：markdown-it + DOMPurify。
- 备份：paim 整库自动带。`CURRENT_DATA_VERSION` → 4。PM 导入清空 memos + 两关系表。
- 偏好：`utils/preferences.ts` 加 `memo.` 前缀。
- 测试：Rust 单测（占位符解析/plain_text/引用重算/级联）、前端单测（占位符/引用去重）、e2e 35/36。
- 文档：项目架构、通用语言、README、CHANGE、docs/e2e测试、缓存及加载优化设计。
- 执行命令先 `cd D:\py-code\paim`。

### 已定（补充）

- 图片渲染：详情原图（lazy + decoding async，失败回退缩略图）；列表/编辑器/选择器用缩略图（200×200）。
- 编辑器：编辑 / 预览切换，单栏。默认阅读态。

### 已定（补充 2）

- 引用插入：光标处插入；无焦点追加末尾；有选区替换。
- 左栏：顶部工具栏（新建 / 搜索 / 排序 / 回收站）；下方标题行列表；宽约 280–320px；行 = 标题 + 2 行摘要 + 引用计数。像素实现时定。
- 侧栏顺序：提示词 / 图像 / 备忘录。MVP 不加快捷键。
- 详情未保存切换：弹确认，确认后丢弃修改。不做自动草稿。

### 待定

- 无。MVP 讨论完成。
