# 设计规范

> 目的：统一界面「动作-颜色」映射与组件使用约定，消除「保存/取消」等按钮因配色相似造成的误导。
> 适用：全部 Vue 组件，Tailwind 类。深色主题专属，无亮暗分支。
> 新增界面请直接引用本文中的 class / 组件，不另创颜色、不手写标签类。

## 目录

| 小节 | 内容 |
| --- | --- |
| [一、铁律](#一铁律) | 蓝/红/绿三色的硬性禁令：蓝只做正向确认，红只做破坏性，绿/琥珀只表状态 |
| [二、颜色](#二颜色) | 「动作-颜色」映射表；按钮动作色、状态与展示色一览 |
| [三、标签（TagChip）](#三标签tagchip) | TagChip 组件变体、计数徽章、尺寸与场景映射 |
| [四、Toast](#四toast全局提示) | 全局提示三色（成功/警告/错误）、居中位置与调用约定 |
| [五、z-index 层级](#五z-index-层级) | 全屏弹层从低到高的 z 值表、组件内局部层级 |
| [六、交互：点击遮罩关闭](#六交互点击遮罩关闭) | 支持/不支持点遮罩关闭的弹窗清单、输入型例外 |
| [七、多行输入自适应](#七多行输入自适应) | `.textarea-autogrow` 的用法：min/max 用 `lh` 表达，`rows` 只作降级兜底 |
| [八、卡片（MediaCard）](#八卡片mediacard) | 全站唯一方卡：三变体（主页/相似度/回收站）、整卡遮罩、文字对齐与场景 props 映射 |
| [九、笔记主页](#九笔记主页) | 双栏面板、右上角工具栏、源码 / 分栏 / 预览、固定状态栏与引用卡片 |
| [十、统计弹窗](#十统计弹窗) | 实时统计、两域汇总卡、语义化三列表格、窄容器卡片化与键盘滚动 |

## 一、铁律

1. **蓝只用于正向确认动作**；取消/关闭/退出一律中性描边，禁用蓝色实心。
2. **红只用于破坏性动作**，且必须前置 danger 确认弹窗（`ConfirmDialog` / `InlineDialog` 的 `danger`），确认键为红实心。
3. **绿=安全、琥珀=收藏/警告状态**；琥珀只在「警告确认」按钮上作为动作色，且必须配明确后果文案。

## 二、颜色

### 设计原则

**颜色 = 动作语义**，而非装饰。决定一个控件颜色前，先回答：这是「正向确认」「退出/取消」「破坏性」「状态展示」中的哪一类？

| 语义                 | 视觉       | 典型文案                     |
| -------------------- | ---------- | ---------------------------- |
| 正向确认（Primary）  | 蓝色实心   | 保存、新建、导入、确定、提交 |
| 退出/取消（Neutral） | 中性描边   | 取消、关闭、退出、返回       |
| 警告确认（Warning）  | 琥珀实心   | 保存会使向量失效             |
| 破坏性（Danger）     | 红色       | 删除、移除、清空、彻底删除   |
| 状态展示             | 绿/红/琥珀 | 安全、敏感、收藏、标签 chip  |

### 动作色（按钮）

1. Primary — 蓝实心（只用于正向确认动作）

    ```html
    <button class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50" />
    ```

1. Neutral — 中性描边（取消/关闭/退出/返回）

   - 小尺寸图标/文字钮同理：`px-2 py-1 text-xs`，边框与底色一致走 gray 系。

    ```html
    <button class="rounded-lg border border-gray-600 px-4 py-2 text-sm text-gray-200 transition-colors hover:bg-gray-700" />
    ```

1. Warning — 琥珀实心（警告确认）

   - 非破坏性但会造成可恢复代价的确认键使用琥珀实心，配深色文字保证对比度：

    ```html
    <button class="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-gray-900 transition-colors hover:bg-amber-500" />
    ```

   - 必须在弹窗文案里写明后果，不允许只靠颜色表达警告。
   - 适用范围：提示词实质修改导致向量失效、已索引提示词合并导致新条不继承向量。

1. Danger — 红色（破坏性）

   - 确认弹窗/内嵌确认的确认键，使用红实心：

    ```html
    <button class="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50" />
    ```

   - 图标入口（删除/移除按钮）用红文字：

    ```html
    <button class="text-red-400 hover:text-red-300" />
    ```

1. Disabled — 禁用

   - 统一 `disabled:cursor-not-allowed disabled:opacity-50`。

### 删除操作的颜色规范

> 删除分三类：**危险确认**、**图标操作**、**文字操作**。不要一刀切「所有删除 hover 变红」。

| 类别 | 常态度 | hover | 适用 |
| --- | --- | --- | --- |
| 危险确认 | 红底白字 `bg-red-600 text-white` | 提亮 `hover:bg-red-500` | ConfirmDialog / InlineDialog 的 danger 主按钮、清空回收站、批量删除、移除关联（红底） |
| 图标操作 | 白/灰图标（`text-white` / `text-gray-400`） | `hover:text-red-400` + `hover:bg-red-500/15` | MediaCard 删除 / 彻底删除、TagChip 删除、标签项删除、组删除、解除关联图标 |
| 文字操作 | 红字 `text-red-400` | `hover:text-red-300` + `hover:bg-red-900/30` | 清除已选标签、解除关联文字 |

- **危险确认按钮必须在静止状态就是红色**：它是不可撤销操作的视觉锚点，不允许改成「灰 → hover 红」；hover 只做提亮。
- 图标操作常态度用中性色，只有指针悬停时才转红；同排的收藏 / 复制等图标保持原有 hover，不受影响。
- 文字操作保持红字常态（清除类动作需要静止可见），hover 只加深底色 / 提亮文字。
- 新增删除入口先归类，再按对应行取 class；不要混用（例如把批量删除改成「灰 → hover 红」）。

### 关闭控件（`CloseButton`）

- 弹窗 / 面板右上 ✕ 统一用 `CloseButton`：无边框、无底色，常驻灰字 `text-gray-400`，hover 灰底；只通过 class 透传定位与尺寸。
- 统一 `title="关闭"` / `aria-label="关闭"`；上下文按钮用 `label` / `aria-label` 覆盖可访问名；保留 `focus-visible` 焦点环，禁用态 cursor + 透明度，不响应点击。
- 适用范围：详情 / 相似结果 / 设置面板 / 统计 / 回收站 / 标签管理 / 实体选择 / 上传 / 新建 / 合并 / 全屏查看 / 笔记图像高度面板。搜索框清除、最近搜索清除、条目移除 / 标签 ✕ 不属于关闭控件，保持各自样式。
- PanelShell（通用设置 / 相似度设置 / 帮助）的关闭钮位于面板内右上角 `right-3 top-3 z-10`，不放到面板外；其他弹窗沿用各自头部内的关闭位置。

### 左侧栏分组

- 顶部：提示词 / 图像 / 笔记主页导航；中部：不打开弹窗的「刷新缓存」与「主页卡片信息」开关；底部：帮助 / 统计 / 相似度设置 / 设置等面板入口。
- 中部操作组用 `my-auto` 在顶部导航与底部工具组之间垂直居中；按钮尺寸、title 与快捷键不变。

### 批量操作栏（`BatchActionBar`）

- 用 `role="toolbar"` + `aria-label="批量操作"`，内部按「选择操作 / 常规操作 / 危险操作 / 退出」分成 `role="group"`，组间用 `role="separator" aria-orientation="vertical"` 分隔；容器保留 `focusgroup="toolbar wrap"`，不支持的 WebView 用 roving tabindex 退回。
- 视觉层级不只靠颜色：全选 / 反选用中性描边，添加标签用蓝色实心，切换收藏用琥珀描边 + 星形图标，删除到回收站用红色实心 + 垃圾桶图标，取消用弱文字；按钮保留可见文字，图标 `aria-hidden="true"` 不改可访问名。
- `切换收藏` 是集合级翻转，不加 `aria-pressed`；批量删除仍需走既有 danger 确认弹窗，工具栏红色只是危险入口，不替代确认。
- hover 限定在 `@media (hover: hover)`，transition 限定在 `@media (prefers-reduced-motion: no-preference)`；按钮最小 24×24，粗指针下放大到 40×40。

### 状态与展示色（表达状态，非操作按钮）

| 状态/用途          | 色（Tailwind class）                                                    | 示例                                             |
| ------------------ | ----------------------------------------------------------------------- | ------------------------------------------------ |
| 安全               | 绿 `bg-green-500`                                                       | 安全 toggle 开启态                               |
| 敏感               | 红 `bg-red-500`                                                         | 安全 toggle 关闭态                               |
| 收藏               | 琥珀渐变 `from-amber-500 to-amber-400`                                  | 收藏按钮激活态；卡片边框 `border-amber-500`      |
| 编辑中标识         | 浅蓝 `bg-blue-900/30 text-blue-300`                                     | 详情页编辑态按钮（不用蓝实心）                   |
| 选中态（列表）     | 靛蓝 `bg-indigo-500/15`                                                 | MediaCard 选中遮罩；checkbox `accent-indigo-500` |
| 选中态（索引）     | 靛蓝 `bg-indigo-900/30 text-indigo-300`                                 | 图像详情关联提示词索引选中                       |
| 标签               | 紫色系 `bg-purple-600/25` / `bg-purple-500`                             | 见「标签」章节                                   |
| 信息浅底 chip      | 蓝 `bg-blue-900/40 text-blue-300` / 绿 `bg-green-900/40 text-green-300` | 标签管理排序序号、首位组标识                     |
| 选择项选中（弹窗） | 蓝 `border-blue-500 bg-blue-500 text-white`                             | 图片选择弹窗选中图                               |
| 拖放目标高亮       | 蓝环 `ring-2 border-blue-500 ring-blue-500/40`                          | 标签管理拖拽落点                                 |
| 拖拽跟随浮层       | 蓝 `bg-blue-600 text-white`                                             | 标签管理拖拽中的组名浮层                         |
| 错误提示           | 红 `text-red-400`、错误框 `bg-red-900/30 text-red-400`                  | 各弹窗错误信息                                   |

### 边框与圆角

> 同一行工具栏内的交互控件必须同高、同圆角；圆角只有三档，禁止随手混用。

| 用途 | 圆角 | Tailwind | 说明 |
| --- | --- | --- | --- |
| 按钮 / 输入框 / 下拉框 / 工具组容器 | 8px | `rounded-lg` | 工具栏、弹窗底部的标准控件 |
| 组内子按钮（搜索组里的 `.*` / `?`、排序组里的 `↑/↓`） | 6px | `rounded-md` | 只出现在有外框的组内 |
| 标签 / 徽章 / 悬浮圆钮 | 4px 或全圆 | `rounded` / `rounded-full` | TagChip、卡片角标、删除圆钮 |
| 卡片 / 面板 | 8px | `rounded-lg` | MediaCard、弹窗、面板 |

- 边框颜色：常驻 `border-gray-600`；激活 / 危险态按语义使用 `amber / blue / red`；
- 组内分隔线：`w-px bg-gray-600`（排序组、搜索组统一）；
- 禁止在同一行工具栏里混用 `rounded` 与 `rounded-lg`（标签管理页曾是反例）。

## 三、标签（TagChip）

> 全部标签统一使用 `TagChip` 组件，交互/形状差异由 props 控制，不手写标签类。
> 颜色语义：**未选中 = 浅紫底，选中 = 深紫底，前景恒白**；计数徽章恒蓝底白字。

### 变体（variant）

| 变体              | 视觉（Tailwind class）                                                                        | 用途                                        |
| ----------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `checked`（默认） | `bg-purple-600/25 border border-purple-400/50 text-white`，hover `hover:border-purple-300/60` | 未选中/基础色（详情页、管理页、卡片、全屏） |
| `solid`           | `bg-purple-500 text-white hover:bg-purple-400`                                                | 标签筛选**选中态**                          |

### 计数徽章（count）

标签名**左侧的行内胶囊**（与名称相隔 `mr-1` = 4px），`bg-blue-600` 蓝底白字、`px-1 text-[10px] leading-4 font-bold`、`tabular-nums` 等宽数字，**选中/未选中都不变色**。

> 宽度随位数自适应，因此**任意位数都不会覆盖标签名**，也不会溢出到相邻标签上。

### 删除按钮（removable = true）

右上角 `-right-2 -top-2` 深灰圆钮（`bg-gray-800 border border-gray-600`）红色 ✕，`opacity-0 group-hover:opacity-90` hover 才显示，点击派发 `remove`。

### 尺寸（size）

| size         | class                   | 高度 | 场景                                           |
| ------------ | ----------------------- | ---- | ---------------------------------------------- |
| `md`（默认） | `py-0.5 text-xs`        | 20px | 筛选区、详情页、管理页                         |
| `sm`         | `text-[10px] leading-4` | 16px | 卡片行（CardTagRow）、图上左下覆盖、全屏查看器 |

> 两档共用根节点的 `px-1`（左右内边距各 4px）：尺寸档只差字号与垂直内边距。

### 场景映射

| 场景                        | 用法                                                                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 标签筛选区                  | `interactive` + `count`，未选中 `checked` / 选中 `solid`                                                                                             |
| 标签管理页                  | `count` + `dimOnHover`，hover 时左右上角各一个镜像角钮（编辑=铅笔 svg 在左上，删除=`✕` 在右上），由外层容器提供                                        |
| 提示词/图像详情标签         | `removable`（✕ 右上角 hover 显示），其余只读                                                                                                         |
| 卡片行                      | `size="sm"`，由 CardTagRow 接管测量与「+n」汇聚                                                                                                      |
| 全屏查看器 / 图像左下角覆盖 | `size="sm"` 只读                                                                                                                                     |
| 添加标签输入框              | 自动完成下拉 `TagAutocompleteInput`：前缀匹配、匹配片段加粗、↑↓ 导航、Enter 提交、Esc 只关下拉；`z-[125]`，配色同 bg-gray-800 / border-gray-700 浮层 |
| 搜索说明浮层                | 普通主页 Teleport 到 body 并用 `ModalZ.contextMenu`；`SearchBar.helpTeleport` 布尔 prop 必须显式默认 `true`（Vue 未传 Boolean prop 会得到 `false`，会让主页浮层留在 `#app` 内被标签 / 卡片盖住）；原生 `<dialog>`（笔记搜索面板）内传 `false` 改为原地渲染，top layer 内按 DOM 层级覆盖；浮层 Esc 处理必须 `preventDefault()`，否则 modal dialog 会随默认行为一起关闭 |
| 最近搜索词                  | 图像 / 提示词 / 笔记三入口共用 `features/search/recentSearches.ts`，最多 10 条，JSON 存 `paim.search.recent.v1`，不进偏好导出；查询生效后置顶去重，连续输入的前缀词在 5 秒内合并为最长词，localStorage 写入去抖 500ms 并在 `pagehide` 时 flush。输入法组合期间不 emit 关键词、不搜索、不写历史，只在 `compositionend` 提交最终词；`Enter` 检查 `isComposing`，并用 `compositionend` 与 `Enter` 的 `event.timeStamp` 50ms 窗口兜住 Safari 乱序，不使用已弃用 `keyCode`。主页点击输入框或时钟按钮展开，笔记搜索面板进入即展开；支持回填、单删、清空。浮层层级规则同搜索说明，浮层与内部列表均 `overscroll-behavior: contain`，滚动历史不带动背后内容 |
| 快捷标签                    | 普通标签的快捷入口，只存名称到 `paim.quickTags.image` / `paim.quickTags.prompt`，各最多 10 个；标签管理弹窗只接受从其他组拖拽添加，移除须经确认弹窗（取消 / Esc 保留，确认后移除）；详情页标签输入框下方与主页批量添加标签弹窗都显示本域快捷标签，只提供点击添加，不提供改名 / 删除；批量弹窗不按已选条目置灰；普通标签改名 / 删除 / 合并时同步快捷列表 |
| 写库后缓存失效              | 主页拖拽 / 批量加标签统一走 `invalidateAfterTagAdd(domain)`：清本侧 `imageTagsCache` / `promptTagsCache` 与对侧详情快照；标签管理保存额外清自动完成候选（见 `views/tagInvalidation.ts`） |

## 四、Toast（全局提示）

> 视觉参考 chat-manager `ToastModal.vue`（深底 + 霓虹描边辉光），配色为 toast 专属引入色。
> 组件：`components/ToastHost.vue`（渲染）+ `components/useToast.ts`（状态与 API）。
> 原则：**所有 toast 一律画面正中心显示**——底部提示易被忽略；错误/警告停留更久。

### 类型与配色（三色）

| 类型      | 视觉（描边/文字/辉光同色）              | 语义                                              | 默认停留 |
| --------- | --------------------------------------- | ------------------------------------------------- | -------- |
| `success` | 绿 `#00ff88`                            | 操作成功（已保存、已移入回收站、已恢复、已复制）  | 2.5s     |
| `info`    | 绿 `#00ff88`（与 success 同色，纯告知） | 中性提示（暂未关联提示词、没有新上传的图像）      | 2.5s     |
| `warning` | 琥珀 `#ffb020`                          | 校验拦截/部分失败（不能为空、请先选择、部分失败） | 4s       |
| `error`   | 红 `#ff5c5c`                            | 操作失败（异常、请求报错）                        | 4s       |

- 红 = 错误反馈（状态色），非操作按钮，不与「红只用于破坏性动作」的铁律冲突（同「错误提示」状态色）。
- 辉光语法：`shadow-[0_0_20px_rgba(R,G,B,0.4),inset_0_0_10px_rgba(R,G,B,0.1)]`，三色各自成套，见 `ToastHost.vue` 的 `TYPE_CLASSES`。

### 布局与交互

- 位置：`fixed inset-0 z-[130] flex flex-col items-center justify-center`，画面正中心，可多条堆叠（gap-2）。
- 容器 `pointer-events-none` 不拦截点击；toast 本体 `pointer-events-auto cursor-pointer`，**点击即提前关闭**。
- 动效：入场 0.4s 弹性上滑（`cubic-bezier(0.34,1.56,0.64,1)` + scale-95），出场 0.3s 下滑淡出。

### 调用约定

```ts
const { showToast } = useToast();
showToast(message, type?, duration?); // type 默认 "info"；duration 缺省按上表
```

- 类型选择：操作成功 → `success`；校验拦截/部分失败 → `warning`；异常失败 → `error`；中性告知 → 省略。
- 错误 toast 建议带原因：`` showToast(`保存失败：${e}`, "error") ``。

## 五、z-index 层级

> 目的：统一全屏弹层的堆叠关系，避免「高 z 弹窗盖住低 z 遮罩」导致点不中、关不掉（如右键菜单）。
> 约定：**遮罩与本体成对出现，遮罩略低于本体；新弹层只能占用「空档」或比当前最高层更高，不得插队同层。**
> 例外（成组占用同一档）：设置类面板与其**在面板内打开的子窗口**——面板 z-128、子窗口 z-129，成对出现、相对关系固定，见下表。
>
> **数值的唯一事实源是 [`src/utils/modalZ.ts`](../src/utils/modalZ.ts)** 的 `ModalZ`（含覆盖层栈公式 `overlayStackZ`）：
> 本表的数字只是为了说明相对关系，改层级请改该文件；组件里不再写 `z-[NNN]` 类，改用内联 `:style="{ zIndex: ModalZ.xxx }"` 引用。
> 组件内部的局部层级（见下一小节）与所在组件强耦合，不进常量表，仍就地写。
>
> **页面动作快捷键必须经过阻塞浮层守卫**：可见 `[aria-modal="true"]` / `role="dialog"` / `role="menu"` / `role="listbox"` / `[data-shortcut-blocker]` 存在时，`Ctrl+A`、`Ctrl+F`、`Ctrl+T`、`F5`、`Alt+I` 不作用于后台主页；浮层内文本输入框的 `Ctrl+A` 保留原生文本选择。自定义 dialog 不会像原生 `<dialog>.showModal()` 一样让背景 inert，因此不能只依赖 `aria-modal` 属性。
> `Ctrl+P/I/N` 是主页导航例外：导航键始终阻止浏览器打印 / 新窗口；可导航收起浮层（详情 / 设置 / 统计 / 帮助，根节点带 `data-navigation-dismiss`）不阻塞切页，App 级浮层由 `closeAppOverlays()` 收起，页面详情由 `onDeactivated` 调 `closeDetail()` / `nested.closeAll()`。确认框、选择器、表单等未标记浮层仍暂停导航，并以 `warning` toast 提示「请先完成或关闭当前弹窗」；同一提示 1 秒内不重复堆叠。
>
> 各层对应的常量键：50 `baseModal`｜60 `contextMenuMask` / `inlineDialog`（同档互斥）｜70 `contextMenu`｜
> 90 `tagDragGhost`｜100 `batchActionBar`｜110 `batchBarDialog` / `statsModal`（同档互斥）｜120 `mergePromptsModal`｜
> 125 `tagAutocomplete`｜128 `panelShell`｜129 `panelShellChild`｜130 `hoverImagePreview` / `toast`；
> 覆盖层栈用 `overlayStackZ(栈内位置)`。

### 全局弹层（fixed / Teleport to body，从低到高）

| z   | 元素                  | 来源                                                                                                                         | 说明                                                         |
| --- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 50  | 业务弹窗本体          | ImageDetailModal / PromptDetailModal / TrashOverlay / TagManagerModal / ImagePickerModal / NewPromptModal / ImageUploadModal | 第 0 层详情 / 普通弹窗，最低一层全屏层；嵌套详情槽与相似结果页从 51 起（按打开顺序，见「关联关系与注意」）                            |
| 51–54 | 覆盖层：嵌套详情槽 / 相似结果页 | NestedDetailSlots、ImagePage / PromptPage / NotePage（`useNestedDetails` 的覆盖层 z 栈） | 按**打开顺序**编号（`z = 50 + 栈内位置 + 1`），至多 4 层；关闭后其余紧凑重排 |
| 60  | 右键菜单遮罩          | ContextMenu                                                                                                                  | 须盖过全部 z-50 弹窗，点击即关                               |
| 60  | 内嵌子对话框          | InlineDialog（TagManagerModal 内嵌 dlg / ImageDetailModal 新建提示词）                                                       | 弹窗内的子对话框，低于右键菜单本体                           |
| 70  | 右键菜单本体          | ContextMenu                                                                                                                  | 高于自身遮罩 1 挡                                            |
| 90  | 标签拖拽跟随浮层      | TagManagerModal                                                                                                              | 纯展示，pointer-events-none                                  |
| 100 | 批量操作工具条        | BatchActionBar                                                                                                               | 悬浮工具条，不挡操作                                         |
| 110 | 确认弹窗 / 统计弹窗   | BatchActionBar 内确认 / StatsModal                                                                                           | 最高业务确认层                                               |
| 120 | 合并提示词弹窗        | MergePromptsModal                                                                                                            | 顶层模态（从相似结果页打开）                                 |
| 125 | 标签自动完成下拉      | TagAutocompleteInput（图像/提示词详情、BatchActionBar）                                                                      | Teleport + fixed 定位，须高于 z-120 顶层模态，低于 Toast     |
| 128 | 设置类面板（遮罩 + 面板） | PanelShell（通用设置 / 相似度设置 / 帮助）                                                                                   | 系统级热键可在应用失焦时打开，故须高于全部业务界面（51+ 覆盖层栈、110/120 模态、125 下拉），低于 Toast |
| 129 | 面板内子窗口          | ConfirmDialog / FontSelect（遮罩 + 菜单）/ BackupImportModal / BackupExportModal / ThumbnailRebuildModal / IntegrityCheckModal | 均 `Teleport to body`，故必须高于面板 z-128，否则会被面板自己盖住；同档内靠 DOM 顺序定先后（遮罩在前、本体在后） |
| 130 | Toast / 悬停预览      | ToastHost / ImagePreviewOverlay（主页 / 相似结果页图像卡悬停 1s 原图 / 合并弹窗即时预览）                                  | Toast 永驻最高层（画面正中心；容器不拦截点击，本体可点击关闭）；悬停预览 pointer-events-none，与 Toast 同档（`ModalZ.hoverImagePreview`） |

### 组件内局部层级（非全屏，仅作用于自身 stacking context）

| z     | 元素                                | 来源                                                    |
| ----- | ----------------------------------- | ------------------------------------------------------- |
| 1     | 卡片选中遮罩（pointer-events-none） | MediaCard                                               |
| 3     | 卡片顶部标签行                      | MediaCard                                               |
| 2     | 删除钮（hover 显示）                | TagChip                                                 |
| 2     | 行内置顶、删除角钮                  | TagManagerModal 行                                      |
| 10    | 底部图例条 / 提交条                 | 详情弹窗、全屏查看器                                    |
| 10    | 详情内查找条                        | PromptDetailModal / ImageDetailModal（useDetailSearch） |
| 20    | 全屏右上关闭钮                      | ImageFullscreenViewer                                   |

### 关联关系与注意

- **同一层内场景互斥**时可共用 z 值（如 z-60 右键遮罩与内嵌子对话框、z-50 各业务弹窗、z-129 面板内子窗口），互不叠加出现，DOM 顺序即决定谁在上；设置类面板（z-128）与其它界面同屏时仍在它们之上，不依赖 DOM 顺序。
- **详情内查找条**（PromptDetailModal / ImageDetailModal）：位于弹窗 z-50 遮罩层内部的 `absolute top-2 z-10`（视口顶部居中、弹窗上方空隙），不 Teleport。嵌套打开更高层弹窗（如详情内再开图像/提示词详情）时，被上层遮罩整体盖住属预期；Ctrl+F 归属由 useDetailSearch 的 guard 决定（只作用于最上层弹窗）。
- **覆盖层（嵌套详情槽 / 相似结果页）的 z 由「打开顺序」决定，不写固定档位**：`useNestedDetails` 里一个覆盖层 z 栈，覆盖层打开即按顺序编号（`z = 50 + 栈内位置 + 1`；第 0 层详情固定 50、不入栈），命中「已在栈里」则抬到最上；关闭出栈、其余紧凑重排。这才能表达「相似结果页压在发起它的详情之上、点结果开的详情又压在结果页之上」。层数有界（≤ 4），不会顶到 InlineDialog(60) / 右键菜单(70)。
- **弹窗内的浮层（如下拉候选）必须 Teleport 到 body 并用 fixed**：详情弹窗本体是滚动容器，绝对定位会被 `overflow` 裁剪；z 取 120 与 130 之间的空档，保证盖住顶层模态、又不遮 Toast。
- **提示词关联图像排序只作用于未删除图像**：最大化层和详情页都按 `images.is_deleted = 0` 取可见集合；后端 `reorder_prompt_images` 用同一集合校验并写 `sort_order`，软删图像的关系行保留原排序，恢复后仍在该位置。

## 六、交互：点击遮罩关闭

> 原则：弹窗默认支持点击遮罩关闭；**内容输入中的场景**除外，避免误触丢失已输入内容。
> 判断标准：遮罩层是否有 `@click.self`（或等价）关闭逻辑，与 z 值无关。新弹窗请按此分类取舍，输入型弹层一律禁点遮罩关闭。

### 支持点击遮罩关闭

| 弹窗 / 浮层             | z    | 说明                                                     |
| ----------------------- | ---- | -------------------------------------------------------- |
| 相似结果页（SimilarSearchModal） | 51–54 | 点遮罩即关（等同 ✕ / Esc）；仅在自己位于覆盖层最上层时响应 Esc（上面还叠着它点开的详情时不抢） |
| 合并提示词弹窗（MergePromptsModal） | 120 | 点遮罩即关（保存中不关） |
| 设置类面板（PanelShell：通用 / 相似度 / 帮助） | 128 | 点遮罩即关                                        |
| ContextMenu 遮罩        | 60   | 点击任意处即关（非 .self，菜单本体 z-70 `@click.stop`）  |
| InlineDialog            | 60   | 默认支持；`closeOnOverlay=false` 时禁用（吞掉点击不关闭） |
| TrashOverlay            | 50   | 点遮罩即关                                               |
| ImagePickerModal        | 50   | 点遮罩即关                                               |
| TagManagerModal         | 50   | 外层遮罩点遮罩即关；内嵌输入对话框例外，见下             |
| ConfirmDialog           | 129  | 点遮罩即关（等同取消）                                   |
| StatsModal              | 110  | 点遮罩即关                                               |
| BackupImportModal / BackupExportModal | 129 | 点遮罩即关                                |
| ThumbnailRebuildModal   | 129  | 点遮罩即关                                               |
| IntegrityCheckModal     | 129  | 点遮罩即关                                               |

### 不支持点击遮罩关闭（须用按钮/Esc 关闭）

| 弹窗                   | z  | 说明                                   |
| ---------------------- | -- | -------------------------------------- |
| ImageDetailModal       | 50 | 遮罩不拦截关闭，走内部按钮             |
| PromptDetailModal      | 50 | 遮罩不拦截关闭，走内部按钮             |
| ImageUploadModal       | 50 | 遮罩不拦截关闭，走内部按钮             |
| NewPromptModal         | 50 | 遮罩不拦截关闭，走内部按钮             |
| ImageFullscreenViewer  | —  | 独立 `image-fullscreen` 窗口（不在主窗口 z 表内），bg-black，仅右上关闭钮 |

> 全屏查看器跑在独立窗口里（`commands/image_fullscreen.rs`），不参与主窗口的 z 层级，故上面的主窗口 z 表中没有它。

### 主窗口与托盘

- 关闭按钮隐藏主窗口到托盘；右键菜单「显示主窗口」、二次启动与托盘左键唤起都走 `commands/main_window.rs` 的 `show_main_window()`：`show + unminimize + set_focus`。
- 托盘左键判定由 `toggle_from_tray()` 统一处理：只有「可见 + 未最小化 + 1 秒内失焦」才收回托盘；最小化、托盘中、被别的窗口压住都唤起并置前。点击托盘会先夺焦，不能用 `is_focused()` 判断。
- 主窗口 `WindowEvent::Focused(false)` 记录失焦时刻；判定阈值与边界由 Rust 单测覆盖，真点托盘由手工验收。

### 相似度设置页说明

- 右上关闭钮左侧放「相似度设置说明」问号入口，复用 `HelpPopoverShell`；浮层 z 取 `ModalZ.panelShellChild`（129），盖在设置面板（128）之上，Esc / 点外部只关帮助。
- 页面只常驻参数控件与必要状态：服务地址、测试结论一行、并发数、两类索引状态、混维告警；启动参数、并发取舍、索引口径、换模型处置与结果页参数写入帮助浮层。
- 索引进度、暂停 / 恢复、取消、结果与中止原因统一由 App 级 `SimilarityIndexTask` 展示，设置面板关闭不中断；混维告警与清旧维度入口是例外，常驻在对应索引分组。
- 任务弹窗形态对齐备份导入 / 导出：原生 `<progress>` + 当前 / 总数 / 失败 / ETA，按钮为最小化 / 暂停 / 继续 / 取消索引；最小化收成整个界面右下角悬浮条，可展开、暂停 / 继续。Esc 在运行中只最小化，结束后关闭。
- 后端 `pause_*_index` / `resume_*_index` 在下一个条目边界生效，取消优先于暂停；暂停期间不领取新条目，在途请求跑完再停。
- 测试结论固定一行；面板自身用 `max-h-[80vh]`：内容短时按内容撑高，不留底部固定空白；内容长时只滚内部。

### 相似结果页说明

- 右上关闭钮下方放「相似结果说明」问号入口，复用 `HelpPopoverShell`（与主页搜索说明同一按钮、定位、Esc / 外部点击关闭、z 层）。
- 结果页只保留查询源与状态：查询源、栏标题 / 计数、控件、脏标记、加载 / 错误 / 空态 / 向量不可用计数；两栏说明、参数与重查、空结果与向量不可用、结果与关闭写入帮助浮层。
- 查询源在源文案上方第一行单独成 chip：图像用蓝（`border-blue-500/50 bg-blue-900/40 text-blue-300`），提示词用紫（`border-purple-400/50 bg-purple-600/25 text-white`）；保留「查询源：图像 / 提示词」文字，不靠颜色单独表达域。
- 结果页的 `Esc` 处理在帮助浮层打开时让位；第一次 `Esc` / 点外部只关帮助，第二次 `Esc` 才关结果页。

### 相似度检索入口

- 详情页不再展示独立的向量状态徽标；同一状态由共享组件 `SimilarityEntryButton` 表达。查询源 `vec IS NOT NULL` 时 `aria-disabled="false"`（可点：靛蓝实心底、白色图标、实线边框，hover / active 有反馈），否则 `aria-disabled="true"`（灰底虚线、灰图标与斜杠，title 提示增量索引，但仍可聚焦）；不靠细边框着色做区分。
- 四处入口共用 `useNestedDetails.openSimilar` 的 `hasVec` 闸门：无向量不打开结果页，也不再现场算 embedding；`LinkedPrompt` / `RelatedImage` 与两张卡片投影一样带 `has_vec`。
- 图像详情大图右下角、提示词详情关联图右下角仅 hover / 键盘聚焦才显示；两处内容字段右上角入口常显。

### 输入场景的特殊处理

- **详情导航键盘判断**：`NavAndIndex` 的方向键只在文本编辑态停用（`utils/focus.ts` 的 `isTextEditingTarget`：textarea / select / 文本型 input / `contenteditable` / textbox 类 role）；按钮、收藏按钮、安全评级 checkbox 保持原生焦点，但 `← / → / Home / End` 仍能切上一条 / 下一条。隐藏 checkbox 用 `label:has(input:focus-visible)` 把 focus ring 画到可见轨道上。
- **TagManagerModal 内嵌 InlineDialog**：输入态（新建/重命名标签、组）传 `:close-on-overlay="false"`，点遮罩无操作，只能点「取消」；确认态（删除标签/组）保持支持点遮罩关闭。
- **ImageDetailModal 内嵌 InlineDialog**（新建提示词）：传 `:close-on-overlay="false"`，点遮罩无操作，只能点「取消」。
- **BatchActionBar 添加标签弹窗**：手写输入弹层，遮罩无关闭逻辑，点遮罩无操作，只能点「取消」。

## 七、多行输入自适应

> 多行输入统一加 `.textarea-autogrow`（定义在 `src/styles.css`）：**不要**再写 `resize-y`，也不要用固定 `rows` 承担最终高度。

- **高度随内容增长**：靠 `field-sizing: content` 实现（本机 WebView2 153 = Chromium 153，该特性自 123 起支持）；运行时若不支持该特性，则退回 `rows` 的固定高度 + 内部滚动，属可接受的静默降级。
- **min / max 由使用处给出，且用 `lh` 而非 `px` / `vh`**，才能随「全局字体大小」联动：
  - 最小高度 `min-h-[calc(Nlh_+_1rem)]`：`N` = 要显示的行数，`1rem` = 该处上下内边距之和（`py-2` → `1rem`，`py-1` → `0.5rem`）。注意 Tailwind 任意值里 `+` 两侧要写成 `_`（CSS `calc` 要求运算符两侧有空白）。
  - 上限 `max-h-[Mlh]`：超出后框内滚动，避免单个字段把弹窗 / 详情面板撑爆。
  - 同时保留 `rows="N"`：既是降级兜底，也让代码一眼看出初始几行。
- **取值口径**（只有两条规格）：**新建类提示词内容 = min 6 行 / max 16 行**（新建提示词弹窗、上传弹窗、图像详情内嵌新建）；**详情页编辑态 = min 1 行 / max 16 行**（内容 / 翻译 / 备注）。
- **为什么不做成组件**：详情内查找（`useDetailSearch`）依赖 `contentEditEl` / `translateEditEl` / `noteEditEl` 等 ref 直接对**原生 textarea** 调 `focus()` + `setSelectionRange()`；组件化要给每个 ref 再套一层 `defineExpose({ el })`，收益小于成本。纯 CSS 方案零 JS、零 ref 改动。
- **实测行为**（真实 WebView2、真实产物 CSS，注入元素探测）：空内容 38px（恰一行，浏览器天然保底一行、不会塌）；`text-sm` 下每行 20px；10 行增高到 218px；30 行封顶（`max-h-[16lh]` = 320px）且框内可滚动。

## 八、卡片（MediaCard）

> 全站方形媒体卡片只有 `components/MediaCard.vue` 一个组件：两个主页、相似度结果、两个回收站共用同一骨架，差异只由 `variant` 与 props 表达。**禁止另写卡片组件**（原相似度专用卡已删除并入）。

### 变体（variant）

| 变体 | 场景 | 顶行 | 角标 | 卡片可点 |
| --- | --- | --- | --- | --- |
| `home`（默认） | 提示词/图像主页 | 勾选、收藏、复制、删除 4 钮（hover 或批量模式才显示） | 无 | 点击打开详情 |
| `similar` | 相似度结果两栏 | 无顶行 | 左上相似度分数（黑底绿字，三位小数） | 点击打开；提示词结果卡右上角有「合并提示词」图标（源为图像时禁用） |
| `trash` | 两个回收站 | 恢复、彻底删除 2 钮（hover 才显示） | 无 | 不可点 |

### 背景与遮罩

- 有缩略图（`thumb` 非空）且卡片信息可见时图片铺满方卡，整张盖一层半透明黑遮罩 `rgba(0,0,0,0.5)`，让所有文字落在恒定暗底上；透明度由组件顶部常量 `CARD_OVERLAY_OPACITY` **单点调节**，要提亮/压暗只改这一个值。
- 遮罩与文字共用 `showHomeCardInfo` 条件，同生共隐：主页关闭「显示主页卡片信息」时遮罩随正文/标签/标题一起消失，只剩背景图；相似度与回收站恒显遮罩，不受开关影响。
- **例外**：相似度图像结果卡结构性无正文（不传 `content`），不叠遮罩（`showCardOverlay = variant !== "similar" || content !== ""`）；score 角标自带 `bg-black/70` 暗底，文件名白字直接压图。图像主页 / 图像回收站即使某张图暂无关联提示词（content 为空）也仍叠遮罩——标签与标题仍需暗底。
- 遮罩之上的所有文字**一律不加 text-shadow**（暗底已保证对比，描边只会发糊）。
- 无缩略图时是 `bg-gray-800` 灰底加居中占位图标，**不叠遮罩**。
- 收藏态边框 `border-amber-500`，其余 `border-gray-700`；选中态叠 `bg-indigo-500/15` 遮罩（见「颜色」章选中态）。

### 文字版式

- 正文行（`content`）：多行、`whitespace-pre-wrap`、**左对齐**；垂直方向放得下时居中、放不下时顶对齐并裁掉开头以下部分（运行时测量，组件更新后重测）。
- 标签行（CardTagRow）：水平居中，超出由组件汇聚为「+n」。
- 底部标题（`title`）：居中单行截断，悬停 title 提示全文（主页传 `titleTip`，文案为「排序字段：值」）；其下副标题（`subTitle`）为灰色小字，回收站固定传「删除于 …」。
- 无 `title` / `subTitle` / `content` 时对应区域整块不渲染；「显示主页卡片信息」总开关（`homeCardInfoVisible`，App 侧栏中部 / Alt+I）只作用于两个主页的 `home` 变体——关闭时文字区与遮罩整体隐藏；相似度结果与回收站始终展示，不读开关。组件内统一由派生量 `showHomeCardInfo = variant !== "home" || homeCardInfoVisible` 控制。

### 场景 props 映射

| 场景 | content | title | 其余 |
| --- | --- | --- | --- |
| 提示词主页 | 提示词内容 | 当前排序值 | tags + 4 钮，`title-tip` 带排序字段名 |
| 图像主页 | 首条关联提示词内容 | 当前排序值 | tags + 4 钮，另有右键菜单 |
| 相似度·图像结果 | 不传（正文留空） | 文件名 `file_name` | `score` 角标；无正文不叠遮罩 |
| 相似度·提示词结果 | 提示词内容 | 提示词标题 | `score` 角标 + 右上角「合并提示词」图标 |
| 提示词回收站 | 提示词内容 | 提示词标题 | `sub-title`「删除于 …」+ 恢复/彻底删除钮；背景取关联首图缩略图 |
| 图像回收站 | 首条关联提示词内容 | 文件名 | `sub-title`「删除于 …」+ 恢复/彻底删除钮 |

- 回收站卡片尺寸固定 200（`TrashOverlay` 用 `FIXED_CARD_SIZE`，不随主页列数缩放）；相似度与主页由虚拟网格按列宽传 `card-size`。
- 回收站的关联信息走**专用查询**（`get_trashed_prompt_thumbs` / `get_trashed_image_first_prompts`）：只要关联关系还在就显示——即使关联的对方也在自己的回收站里（两边都删仍互显背景/正文）；主页查询则只含未删除的关联方。映射独立于主页状态，随回收站打开拉取（按 500 分批）、关闭即释放。
- 根节点始终带 `data-card-drop-id`（条目 id），e2e 与拖拽逻辑据此定位卡片。

## 九、笔记主页

- 页面外壳与另外两个主页一致：`px-6 pt-3 pb-4`，顶部单行工具栏，下面是 `rounded-lg border border-gray-700 bg-gray-800` 双栏面板。
- 左侧称「笔记列表」，右侧称「笔记详情」；术语定义见 `通用语言.md`。
- 笔记列表展开占 `w-[clamp(260px,22vw,340px)]`，收起占 `w-16`；笔记详情占 `min-w-0 flex-1`。两侧滚动容器加 `min-h-0`、`overscroll-behavior: contain`、`scrollbar-gutter: stable`。
- 笔记列表工具栏位于列表顶部，展开时左侧放 `size="sm"` 的笔记排序、右侧放收起按钮；收起态不渲染笔记排序，只保留收起按钮。收起按钮用原生 `<button>`：`aria-expanded` 表达展开状态，`aria-controls` 指向列表滚动区。收起态只显示首图，标题 / 复选框 / 星标 / 标签行不渲染，批量选择自动退出；首图用原生 `title` 显示列表项标题。宽度过渡 120ms，`prefers-reduced-motion` 下取消。
- 笔记列表项固定四部分：复选框、首图、标题、星标；正文摘要不显示、标题下第二行留空供后续放标签，引用统计与更新时间移到笔记详情底部状态栏右侧。列表保持普通列表，不再内联显示搜索命中。
- 笔记搜索用原生 `<dialog>` 弹层展示命中卡片：搜索框、状态行、命中列表；默认最多取前 100 条命中笔记、最多展示 100 处命中，超出明确提示。弹层左右各留 `5vw`、上边距固定 `4rem`，宽度取可用区域 90%，内容增加时只向下扩展，达到最大高度后结果区内部滚动。标题与快捷键副标题同一行，不浪费垂直空间。命中卡片两列网格排布，每行两张；卡片内保持标题行 / 正文片段结构，正文片段固定渲染三行，命中行居中，首尾不足时用空行补齐，单行过长用省略号截断，用原生 `<mark>` 高亮标题 / 正文片段，`↑↓` 选择、`Enter` 跳转、`Esc` 关闭；点击卡片关闭面板，再打开目标笔记并在标题输入框选中命中词，或在预览中滚动到约 1/3 高度并临时高亮，3 秒后自动清除。源码视图退化为 textarea 选中并滚动到插入点。
- 顶部笔记工具栏固定顺序：搜索按钮 / 回收站；搜索按钮显示「搜索笔记标题或正文 · 共 N 条笔记」并打开独立搜索面板，不在主页列表内联筛选；笔记排序移到笔记列表工具栏。
- 新建笔记只有底部居中悬浮按钮一个入口：`absolute` 容器使用 `inset-x-0 + flex justify-center`，在展开态与收起态都相对笔记列表水平居中；不随列表滚动；圆形半透明、只显示 `+`、悬停提示「新建笔记」、命中区 44px；列表滚动区留 64px 底部内边距。批量操作栏出现时按钮上移到其上方。新建后聚焦原生「笔记标题」输入框；打开已有笔记不抢焦点。
- 批量操作栏按「全选 / 反选 / 收藏 / 删除到回收站 / 取消」排列。删除前用 `ConfirmDialog` 确认，后端单条 SQL 批量软删；失败保留选择，成功后退出批量态、刷新列表并提示实际删除条数。当前打开的笔记也被删除时清空详情回到空态；回收站可恢复。
- 笔记主页用页面级 `Ctrl/Cmd+A` 按焦点分发：文本输入框 / `contenteditable` 保留原生全选；Markdown 预览（`data-note-preview`、`tabindex="0"`）只选中预览文本；其他区域选中当前筛选结果并打开批量操作栏。初始焦点在 body 或侧栏链接时也能全选，不依赖列表先获得焦点。重复按保持“全选”而不是反选。
- 右侧 header 固定 `h-14 px-8`：标题输入在左，工具栏在右；工具栏顺序为视图组 / 添加引用 / 收藏 / 删除，不随查看 / 编辑切换布局。
- 引用选择器的提示词页签使用两列卡片网格；每卡左侧显示 64×64 首图缩略图，右侧显示标题与两行正文摘要。首图来自 `get_prompt_thumbs`，无关联图像或缩略图缺失时显示灰色占位；图像页签仍保持缩略图网格。两个页签都只请求并展示前 100 条，不提供加载更多，底部信息栏显示“显示前 N 条”。
- 提示词详情的「图像选择界面」与笔记「添加引用」共用 `EntityPickerModal` 外壳和 `usePickerQuery` 查询状态，默认同为 `baseModal`；外壳只管弹窗、筛选栏、布局、选中态和底部操作，数据加载 / 相似度排序 / 关联写库 / 插入 Markdown 由各调用方保留。图像页签复用标签筛选、排序和筛选变更清空选择；缩略图自愈只在图像主页常驻触发，提示词主页与选择界面都不再自愈。切换页签时清空搜索 / 标签 / 排序，避免图像筛选条件带入提示词页签。
- 正文区占满操作栏与状态栏之间的可用宽高，语义名为「正文区」；四周不留外层空白，文字内容只保留统一 `p-4` 内边距，不设最大宽度。
- 三种视图：
  - 源码：textarea 直接填满正文区。
  - 分栏：左右两栏等宽、各有滚动容器并双向滚动同步（滚动任一栏，另一栏按内容位置跟随：markdown-it 块级 token 的 `token.map` 在预览块输出 `data-source-line` / `data-source-end-line`，源码侧用高亮层 `.note-source-line` 的真实行几何（含软换行），折线映射见 `noteScrollSync.ts`；拖拽排序与程序化定位（搜索跳转 / 定位卡片 / 插入引用 / 滚到光标）期间抑制同步），中间只用 1px 竖线 `border-l` 分隔，不留 gap。
  - 预览：滚动容器直接填满正文区，不叠加预览卡片边框或底色。
  - 默认分栏；用户点击视图按钮后写入 `notes.edit_view`，每条笔记独立记忆。添加引用与窄窗口回退属于临时切换，不写库；窄窗口保存 `split` 偏好，变宽后恢复分栏。
- 底部状态栏在正文滚动区外，`h-8 border-t px-8`；左侧显示保存状态 / 错误 / 重试，右侧显示引用统计与更新时间，不随正文滚动。
- 图像引用用 `span.note-image-card`：`display: inline-block`、`inline-size: fit-content`、`max-inline-size: 100%`、`margin: 0`，卡片贴着单图；用 `span` 避免浏览器在 Markdown 段落中自动闭合 `figure` 的非法嵌套。连续图像引用包成 `span.note-image-row`，用 flex 水平居中、自然换行、图像间距 `0.25em`，不引入固定列数或强制不换行。正文文字和提示词引用不进入图像行，保持原布局。相邻图像组成同一行，高度写在占位符的可选 `?h=<px>` 上，调整任一图像都会同步写入整行，范围 120–720px、步长 20px、默认上限 420px。提示词引用用 `<article>` 卡片（标题 + 正文）。两者的跳转 / 调整入口是各自右上独立图标按钮，默认 `opacity: 0`，hover / `focus-within` 才显示；正文不跳转，缺失目标用虚线 chip；不加 caption。
- 引用块只在与相邻正文之间保留一个空行：连续图像同段、提示词各占一段、不同引用段之间一个空行；插入时归一化边界已有的连续空行，不产生 `\n\n\n`，空笔记插入后也没有首尾空行。插入完成后，源码 textarea 滚动到 caret 所在行的底部，Markdown 预览按插入块最后一张卡片的底边对齐到视口底部；图片异步加载后再校正一次，确保新插入内容底部可见。同一引用 id 重复出现时按 caret 前的出现次数定位对应卡片。
- 同一引用（按 `kind + id` 身份）在正文中重复出现时，预览卡片带可见的「重复 n/m」文字角标（n=第几次、m=共几次），配 `title` 说明；单次引用不渲染角标。角标用文字而非单一颜色表达语义，图像卡放左上避开右上控件，提示词卡用 `<header>` 与标题同区；角标不改变卡片尺寸与排序 / 定位用的 `data-note-ref-index`。
- 笔记卡片右上「打开详情」以**正文引用出现顺序**为快照（保留重复，重复引用即多个查看位置），图像 / 提示词对称；快照在点击那一刻冻结，停留期间正文编辑不改当前详情的 order。嵌套槽用 `openNested(kind, id, snapshotIds)` 传快照，批量取卡按 order 重建，槽 `:key` 用换代 token（快照内翻页不重建详情）。`useDetailSnapshot` 以 0-based 位置为主键、`currentId` 派生，重复 id 才能按位置翻页；主页卡片 / 相似结果 / 二级跳转不传快照，仍为单卡。
- 笔记图像预览**双击**直接进入独立全屏查看（不经过详情弹窗）：以正文全部图像引用顺序为快照（保留重复），起始位置为双击那张的 occurrence；载荷复用 `ImageFullscreenPayload`（`src` 留空由查看器按 id 惰性解析）。只认图片本体，右上角按钮 / 拖拽柄仍走各自单击行为。
- 引用排序只在编辑 / 分栏 / 预览的 Markdown 预览中提供：每张图像 / 提示词卡片有专用拖拽柄，支持 pointer 拖拽与 `Space` / 方向键 / `Escape` 键盘排序；插入标记按真实卡片间隙绘制，同一行用竖线、跨行用横线、首个位置用左侧竖线、行尾用右侧竖线。排序按全局引用 occurrence 交换 Markdown 占位符片段，正文和空行不变，`?h=` 参数随图像移动；重复 id 按 occurrence 精确定位。确认后写回 `draftContent` 并走现有自动保存，不直接改 `note_*_relations.sort_order`。源码定位反馈只在分栏启用：点击卡片或「在源码中定位」按钮时，源码 textarea 选中对应占位符并滚动到可见位置，卡片短暂描边；对称方向点击源码里的引用占位符（光标落在 occurrence 区间内、选区收起时）→ 预览滚到对应卡片并短暂描边（`.is-preview-located`），live region 播报「已在预览中定位：…」，不抢 textarea 焦点；源码单栏和预览单栏不提供该交互。
- 笔记编辑有应用级撤销 / 重做：`Ctrl/Cmd+Z` 撤销，`Ctrl+Y` 或 `Ctrl/Cmd+Shift+Z` 重做；撤销栈和重做栈各 10 步。标题与正文连续输入 600ms 内合并为一步，插入引用 / 引用排序 / 图像高度调整各为一步。切换笔记和新建笔记会清空历史；保存后的内容规整只替换当前快照，不新增步骤。
- 坏引用占位符只识别 `paim:image` / `paim:prompt` 两类候选，统一扫描器按中括号数量、id、`?h=` 给出错误原因；其他形式当普通文本。合法判定必须 anchored，避免同一行后面的合法引用把前面的坏引用误判为合法。预览与源码统一用红色底 + 红色波浪下划线，不共存橙色虚线 / `!` 标记；预览 chip 用 `title` 显示具体原因。语法合法但目标丢失仍用现有「已删除」口径。渲染器最外层异常兜底为纯文本提示，不让整篇预览崩溃。
- 源码区的 `[[paim:...]]` 占位符使用透明 textarea + `aria-hidden` 高亮层：图像蓝、提示词紫、坏引用红底与波浪下划线。高亮层不插入任何额外字符，也不给 placeholder span 加 padding / border / margin；两层共享字体、padding、line-height、换行规则与滚动条占位并同步滚动，避免视觉错位。textarea 仍是唯一可聚焦、可编辑、可被读屏读取的控件。
- 源码 / 分栏左侧显示**物理行号**（按 `\n` 计数）：高亮层把源码切成独立 block 行，每行带 `data-line`，行号由 `::before` 生成（`aria-hidden` 层内，不进读屏）；软换行只增高该行、不新增行号，空行占号。两层左侧同留 gutter，保证 textarea 光标与高亮文字对齐。
- Markdown 预览的 `.note-md` 固定 `height: 100%`：长内容不撑高 html（否则 WebView2 把内容 block 高度算进 `html.scrollHeight`，整页右侧多出滚动条）；滚动只由父级 `overflow-y-auto` 预览容器承担。
- 源码区行操作快捷键对齐 dnote：`Alt+↑/↓` 移动光标所在行（多行选区整块移动）、`Ctrl/Cmd+D` 删除光标所在行；行按 `\n` 切分，纯计算移植自 dnote 的 `noteLineOps.ts`，选区终点落在行首时那行不算选中。判定用 `e.code`、组字中放行（`isComposing || keyCode===229`），经 `setDraftWithHistory` 进撤销栈，顶 / 底边界拦下但不改文本。
- 分栏任意行点击定位：在源码点击任意普通行（选区收起）→ 预览滚到包含该行的叶子块并短暂描边 `.is-preview-located`（已可见只描边不滚；引用占位符仍优先走卡片定位）；在预览点击任意普通块（链接 / 按钮 / 卡片 / 拖拽柄优先，双击选词与拖选不触发）→ 按点击纵坐标换算源码行（`lineFromBlockClick`），源码高亮该行 `.is-source-line-located`（行底色 + 左侧蓝条 + 行号提亮，1200ms）并滚到可见；不改选区 / 不抢焦点，程序化滚动抑制滚动同步，live region 播报「已在预览 / 源码中定位：第 N 行」。
- 列表行 hover / 选中 / 焦点反馈保持一致；选中态同时用底色、左侧 2px 蓝条和 `aria-current`，不只靠颜色。
- 交互过渡控制在 120ms；`prefers-reduced-motion: reduce` 下取消缩放与位移。

## 十、统计弹窗

- `StatsModal` 每次打开实时查询 `get_statistics`，不缓存；标题区说明「实时读取」，关闭按钮 32×32 且支持 Esc / 点击遮罩关闭，打开时聚焦关闭按钮，关闭后把焦点还给原触发元素。
- 顶部用三张汇总卡展示笔记 / 提示词 / 图像未删除记录数，数字用等宽数字；中部是独立的「笔记统计」区，用 `role="group"` + 单列 `<table>` 展示总数（含回收站）、回收站、有图像引用、有提示词引用、无引用，每行左侧标签、右侧数字；右侧保留双域三列表格（`统计项` / `提示词` / `图像`），首列用 `th[scope=row]`，表格带 caption，滚动容器 `role="region"` + `aria-label="统计表格"` + `tabindex="0"`。
- 表头纵向 sticky，行头横向 sticky；分组末行用较亮分隔线，共用项两侧都有数字，缺项格显示 `-` 并在弹窗底部解释含义。提示词列用紫色、图像列用蓝色，颜色只辅助区分域，数值本身仍靠列头与表头语义表达。
- 汇总卡与中部内容区共用三列栅格：汇总卡三张各占一列；弹窗容器 ≥40rem 时笔记统计表单列占第一列、主统计表占后两列，外框与汇总卡左右边界对齐；窄容器时两块内容垂直堆叠。主表用 `fit-content` + `margin-inline: auto` 在自身容器内左右居中，数值列右对齐，减少空白。
- 表格容器用 `container-type: inline-size`；窄于 28rem 时表头隐藏、每行转为两列卡片，单元格用 `::before` 注入「提示词 / 图像」标签，缺项格不加标签，避免读屏重复。
- hover 仅在 `@media (hover: hover)` 生效，transition 仅在 `prefers-reduced-motion: no-preference` 生效；粗指针下关闭按钮扩大到 44×44。
