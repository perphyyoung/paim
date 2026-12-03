# todo

本文件仅供临时性的进度追踪，其它文件不得引用。

## 背景

- 本地命令先 `cd D:\py-code\paim`。
- note = 笔记，remark = 备注列；不复用；英文 `note`。
- 第三主页：路由 `/notes`，侧栏顺序为提示词 / 图像 / 笔记，MVP 不加快捷键。
- 主页布局：左侧标题行列表，右侧详情；非卡片网格，非弹窗详情。
- 正文为 Markdown，存 `content_md`；`plain_text` 为派生列。
- 引用只指向已有图像 / 提示词，不在 note 内上传；多条引用保持单向。
- 占位符定稿：图像 `[[paim:image:<id>]]`，可选 `?h=<px>` 指定同行高度；提示词 `[[paim:prompt:<id>]]`。
- 保存时由后端解析占位符，重建 `note_image_relations` / `note_prompt_relations`；关系表用于计数与首图，渲染事实源仍是 `content_md`。
- 同行图像：同一段落内仅用空格 / 制表符分隔的图像共享高度；调整任一图像时整行同步写入。
- 提示词引用渲染为卡片：标题来自库内 title，正文来自库内 content；正文完整进 DOM，视觉最多 3 行。
- 图像替换、提示词合并写入 `entity_redirects`（from_kind / from_id / to_kind / to_id）；提示词侧是合并（新建 C，软删 A/B），不是替换。
- 解析顺序：活 id 优先 → redirect 到最新活实体 → 无活实体置灰；不改 Markdown，不改关系表里的 raw id。
- 表：`notes`（content_md、plain_text、软删、收藏、按条目持久化的 edit_view）、两张关系表、`entity_redirects`；FK CASCADE，保留 `sort_order`。
- `CURRENT_DATA_VERSION` → 6；PM 备份导入清空 `notes` 与两张关系表。
- 后端：`domain/note_service.rs`（+ `note_service.test.rs`）、`commands/note.rs`、`lib.rs` 注册。
- 命令口径：list page / list ids / trash / get / create / update / delete / restore / purge / restore_all / empty_trash / batch fav。
- 前端：`views/NotePage.vue`、`features/note/components/{NoteMarkdownView,NoteReferencePicker}.vue`、`features/note/noteMarkdown.ts`、`features/note/noteRender.ts`。
- 复用：usePagedBlocks、SearchBar、SortGroup、TrashOverlay、BatchActionBar、NestedDetailSlots、ConfirmDialog。
- Markdown 渲染用 markdown-it + DOMPurify；标题必填但存量空标题不迁移。
- 自动保存：标题 / 正文改动后 600ms 落库；切条 / 新建 / 卸载前 flush；保存序号防竞态；无保存 / 取消按钮与未保存确认。
- 视觉：首屏自动打开第一篇；默认左右对照，可切源码 / 分栏 / 预览，<700px 回退单栏；源码 / 预览占满笔记详情；状态栏固定在正文下方，不随正文滚动。
- 引用卡片：正文不跳转；图像 / 提示词卡片 hover 时显示右上图标；图像右上可调高度，面板半透明。
- 文档分工：README 只写怎么用；术语在通用语言，结构在项目架构，设计在 docs/design，决策在 docs/开发经验，踩坑在 docs/lessons，变更在 CHANGE。

## 已完成

- 三表 + redirect、note_service / commands、NotePage、Markdown 渲染、引用选择器、回收站 / 收藏 / 批量选择。
- 首屏自动打开第一篇；默认左右对照，可切源码 / 分栏 / 预览，切换状态按笔记写入 SQLite；正文区占满详情页，分栏中间仅一条竖线；<700px 回退单栏。
- 搜索框显示当前条数；右上角只保留视图切换、添加引用、收藏、删除；状态栏固定在正文下方；笔记排序在笔记列表工具栏，收起后隐藏；笔记列表可向左收起，收起后只显示首图；新建笔记统一用列表底部居中悬浮 +，悬停提示「新建笔记」，新建后自动聚焦标题。
- 标题必填（存量空标题不迁移）；标题 / 正文改动 600ms 自动保存；无保存 / 取消按钮与未保存确认。
- 草稿预览：选择器带回 file_name / relative_path / title / content，保存前即可渲染新插入的图像 / 提示词卡片。
- 连续图像空格分隔并排，在 Markdown 预览中水平居中且间距紧凑；容器不足自动换行；同行共享高度；悬停图像可调高度，正文点击不跳转，右上图标打开详情。
- 插入引用只留必要空行：块内段间一个空行，块与相邻正文之间一个空行，不累积多余空行。
- 引用选择器提示词页签两列展示，卡片左侧显示对应提示词首图缩略图。
- 图像选择界面与笔记引用选择器共用实体选择器外壳和查询状态，两个页签统一支持搜索 / 标签 / 排序。
- 提示词引用渲染为含标题和正文的卡片，右上图标打开详情；图像 / 提示词卡片入口均为 hover 显示。
- 笔记列表支持批量删除到回收站；确认后批量软删，当前笔记被删时清空详情，回收站可恢复。
- 提示词关联图像排序只作用于未删除图像；软删关系保留，失败写日志并从后端回滚。
- 笔记主页 Ctrl+A 按焦点分发：非文本区域全选当前筛选结果，Markdown 预览内只选预览文本，文本输入框内保留原生全选。
- 详情 / 设置 / 菜单等阻塞浮层打开时，主页快捷键暂停，不再全选后台卡片或笔记。
- `Ctrl/Cmd+P/I/N` 为应用内全局主页切换；可收起详情 / 设置等可导航浮层，确认框等未完成界面暂停并提示；离开笔记页前保存草稿。
- 缩略图自愈只保留图像主页；提示词主页、选择界面与按需解析改为只读，缺图显示占位。
- 笔记引用选择器图像 / 提示词页签明确最多展示前 100 条，底部显示“显示前 N 条”。
- 插入引用后源码滚动到 caret 底部，Markdown 预览按新插入块底边对齐，图片加载后再校正。
- 引用排序：预览卡片支持拖拽与键盘换位，按 occurrence 改写 Markdown 占位符顺序并自动保存。
- 分栏中点击引用卡片会在源码选中对应占位符并滚动到可见位置，其他视图不启用。
- 笔记编辑撤销 / 重做各 10 步：输入合并，插入引用 / 排序 / 高度单步，Ctrl+Y 重做。
- 坏引用统一红色下划线并区分中括号 / id / 高度错误；只识别 paim:image / paim:prompt。
- 源码占位符按图像 / 提示词 / 坏引用着色。
- 主页拖拽 / 批量加标签统一清本侧详情标签缓存与对侧详情快照。
- 批量操作栏按语义分组，添加 / 收藏 / 删除使用不同动作层级样式。
- 统计弹窗汇总卡、语义化表格与窄容器卡片化；新增独立的笔记统计区。
- 笔记搜索改为覆盖式命中面板，支持点击后定位标题 / 正文并临时高亮；面板顶部固定、命中卡片两列排布、正文片段三行且命中行居中。
- 三个搜索入口共用最近 10 个搜索词，支持回填、单删与清空；笔记搜索进入即展开，滚动不带动背后内容，连续前缀合并最长词，IME 中间态不写历史。
- 文档已同步：README、通用语言、项目架构、CHANGE、docs/design、docs/开发经验、docs/lessons、docs/e2e测试、HelpView。

## 待完成

- P1：实体侧「引用到笔记」/ 反查。
