# todo

本文件仅供临时性的进度追踪，其它文件不得引用。

## memo（备忘录）主页

### 已定

- memo = 备忘录。note = 备注列。不复用。英文 `memo`。
- 第三主页。路由 `/memos`。侧栏 label「备忘录」。
- 布局：左侧标题列表（行），右侧详情。非卡片网格。非弹窗详情。
- 正文：Markdown。存 `content_md`。初期渲染，后期可扩展。
- 引用：自定义同形占位符。图像 `[[paim:image:<id>]]`。提示词 `[[paim:prompt:<id>]]`。
- 占位符定稿：`[[paim:image:<id>]]` / `[[paim:prompt:<id>]]`。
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
- 编辑：Markdown textarea + 实时预览（左右对照）。引用选择器插入占位符到光标。
- 阅读：`paim:image` 显示图，点击 nested 图像详情。`paim:prompt` 点击 nested 提示词详情。软删目标置灰。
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
- 编辑器：默认左右对照；可切源码 / 分栏 / 预览；窄窗回退单栏；查看 / 编辑控件统一在右上角工具栏。

### 已定（补充 2）

- 引用插入：光标处插入；无焦点追加末尾；有选区替换。
- 左栏：顶部工具栏（新建 / 搜索 / 排序 / 回收站）；下方标题行列表；宽约 280–320px；行 = 标题 + 2 行摘要 + 引用计数。像素实现时定。
- 侧栏顺序：提示词 / 图像 / 备忘录。MVP 不加快捷键。
- 详情自动保存：标题必填（存量空标题不迁移）；标题 / 正文改动 600ms 自动落库；无保存 / 取消按钮，无未保存确认。
- 进入 memo 主页自动打开第一篇；源码 / 预览占满详情区，分栏保持左右对照。

### 实施状态

- MVP 代码已完成：三表 + redirect、memo_service / commands、MemoPage、Markdown 渲染、引用选择器、回收站 / 收藏 / 批量选择。
- 首屏自动打开第一篇；默认左右对照，可切源码 / 分栏 / 预览；<700px 回退单栏。
- 操作栏：源码 / 分栏 / 预览 / 添加引用 / 收藏 / 删除统一在 header 右上角；自动保存状态栏固定在正文下方，不随正文滚动。
- 草稿预览：选择器带回 file_name / relative_path / title / content，保存前即可渲染新插入的图像 / 提示词卡片；连续图像空格分隔并排、容器不足自动换行；正文不跳转，右上图标打开详情。
- 文档：README 只写怎么用；术语在通用语言、结构在项目架构、设计在 docs/design、决策在 docs/开发经验、踩坑在 docs/lessons、变更在 CHANGE。
- 测试：Rust `memo_service` 8 条；前端 `memoMarkdown` 纯逻辑；e2e 35 / 36 / 37 通过。
- 后续（P1）：实体侧「引用到备忘录」/ 反查、批量删除、引用排序、并排图、笔记标签、全文检索、统计列。
