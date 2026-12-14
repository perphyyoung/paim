# Lessons — 排查记录

## 速查表

| 节  | 主题                                                      | 一句话教训                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | 冷启动自动弹详情弹窗 / 弹窗子数据为空                     | 嵌套 Teleport 的多根组件卸载不可靠，需父级 `v-if` 兜底销毁；被 `v-if` 强制卸载的弹窗，初始化 watch 必须加 `immediate`。                                                                                                                                                                                                                                                                                                                                |
| 2   | 「打开本地保存位置」定位失败                              | 最终改走 `SHOpenFolderAndSelectItems`：`explorer /select,` 既挑参数形式（拆分 + 全反斜杠），又有新窗口冷启动竞态（首次只到目录、第二次才选中）。                                                                                                                                                                                                                                                                                                       |
| 3   | tauri-specta BigInt 导出报错                              | 先查 Builder 级配置，禁止为绑定导出改业务类型；不猜 API（docs.rs 不可用时读本地 registry 宏源码）；批量替换后必须全局扫描。                                                                                                                                                                                                                                                                                                                            |
| 4   | e2e 失败定位不到报错行                                    | 报错行与 call log 都在完整控制台输出里，`error-context.md` 只有页面快照。                                                                                                                                                                                                                                                                                                                                                                              |
| 5   | e2e 用例间点击被遮罩拦截                                  | worker 共享实例跨用例保留 UI 状态（弹窗没关）；复位统一放 `page` fixture（用例前 reload），worker 首用例跳过。                                                                                                                                                                                                                                                                                                                                         |
| 6   | pm 备份导入 dev 失败、release 正常                        | vite chokidar 持有数据目录句柄挡住「整目录改名」；watch.ignored 改白名单，占用进程用 LockHunter/资源监视器查。                                                                                                                                                                                                                                                                                                                                         |
| 7   | e2e 上传弹窗偶发不关                                      | 异步测试缝（mock invoke）返回后必须等 UI 证据（预览出现文件名）再走下一步，全量跑负载高才复现。                                                                                                                                                                                                                                                                                                                                                        |
| 8   | e2e 全量偶发「页面消失」                                  | 高负载下 webview 被销毁重建（无 crash 事件），旧 Page 引用报废；「全量偶发一红、单跑必绿」判环境偶发，不改代码。                                                                                                                                                                                                                                                                                                                                       |
| 9   | 格式化重排出无关 diff / vitest 解析失败                   | 前端与 e2e 格式化只用 `pnpm format:ui`（oxfmt）；独立测试配置的隐含假设（如 `@` 别名）要随代码演进同步复核。                                                                                                                                                                                                                                                                                                                                           |
| 10  | 数据到了却一张卡片不渲染                                  | `shallowRef` 持有传给子组件的集合必须整体换新数组；原地改 + `triggerRef` 不变 prop 引用，子组件不重算。                                                                                                                                                                                                                                                                                                                                                |
| 11  | 万级压测切图像页「未响应」（SQL 根因）                    | 相关子查询即使索引齐全也可能计划退化（151s）；计数用派生表聚合、筛选用 IN/NOT IN，两域写法必须对称。                                                                                                                                                                                                                                                                                                                                                   |
| 12  | 万级卡死的架构根因                                        | Tauri 2 同步命令在宿主主线程执行，慢 SQL 会冻结窗口；耗时命令一律 async + spawn_blocking 后台化。                                                                                                                                                                                                                                                                                                                                                      |
| 13  | 压测诊断时 paim.log 0 字节 / 修复未生效                   | `tauri build --debug` 前端日志全 no-op，诊断必须 `pnpm dev`；是否生效靠日志耗时对账；分步日志「开始无完成即嫌疑」。                                                                                                                                                                                                                                                                                                                                    |
| 14  | 特殊标签不显示 + 统计一直转                               | 同一逻辑两份实现是「修一份漏一份」的温床；未修的慢命令占单连接锁，把排队的其他命令一起拖死。                                                                                                                                                                                                                                                                                                                                                           |
| 15  | Arc 化后编译错误分两轮才清完                              | 重构后用跨行扫描 + 编译器收尾；同文件编辑必须串行；投影类改造要过「命令签名/事件载荷/局部 interface/排序索引」四检查面。                                                                                                                                                                                                                                                                                                                               |
| 16  | 掉盘后 bindings 静默缺新命令                              | 磁盘异常恢复后 cargo 指纹与文件内容都可能部分回滚：`cargo clean -p <主crate>` 强制重编，并用 grep 逐文件核对本轮全部改动；改 tauri-specta 注册后必须 grep 复核 `collect_commands`/`collect_events`。                                                                                                                                                                                                                                                   |
| 17  | 孤儿文件扫描把所有文件误判为孤儿                          | 磁盘路径与 DB 路径做差集前，必须统一**基准目录**和**分隔符**；DB 存的是 `images/...`（相对 dataDir + 正斜杠），walk 必须也相对 dataDir 且反斜杠转 `/`，否则差集永远不匹配。                                                                                                                                                                                                                                                                            |
| 18  | 全屏查看器关闭后详情弹窗下沿跳动 / 退出多一步「伪全屏」   | 主窗口切原生全屏，退出时的「装饰 → 客户区尺寸」过渡帧躲不掉（不是黑底+顶栏就是下层跳动）；改为查看器独立窗口、主窗口全程不动。                                                                                                                                                                                                                                                                                                                         |
| 19  | e2e 假 embedding 自带「假相似」                           | 伪向量取值区间非零均值（`[-0.5, 0)`，均值 -0.25）→ 任意两条余弦恒 ~0.75，阈值判定类用例失真；测试替身也要有正确的统计性质（零均值 + 各向异性基线），并加断言锁住。                                                                                                                                                                                                                                                                                     |
| 20  | e2e 相似度用例的两个交互坑                                | 悬浮面板 helper 不幂等（第二次点齿轮被自己的遮罩拦下）、持久化阈值偏好在共用 profile 里跨用例串味；helper 幂等 + 起点显式「重置」+ 收尾清偏好。                                                                                                                                                                                                                                                                                                        |
| 21  | e2e 用例全绿、整轮却 exit 1                               | 收尾删数据目录必须与进程退出**串行**（kill 返回 ≠ 句柄释放）；删除可重试、失败改名让位且**绝不抛**（teardown 不该改测试结论）；泄漏的实例目录会被下轮同序号复用旧库，故 globalSetup 起跑前必扫残留。                                                                                                                                                                                                                                                   |
| 22  | 全屏查看按一次 → 跳两格 / 叠加层导航穿透                  | 共用胶囊 `NavAndIndex` 已内置 document 键盘导航，查看器又自注册了一份 window 监听，一次按键走两次（≥3 张图才可见）；**能力已内置就别在调用方再实现一份**。同源另一面：document 监听**不区分层级**，叠加层打开时要给被盖住的胶囊传 `disabled`，否则 ←/→ 会把底层条目也切走。                                                                                                                                                                            |
| 23  | 打标签后「无标」计数不动                                  | 特殊标签计数是**内存聚合值**，不随卡片列表更新；打标签两条入口只刷了筛选区（选项还叫 `loadTagFilter`，只含普通标签计数）→ 收成 `reloadTagViews()`（筛选区 + 特殊命中数）注入所有改标签关系的入口（批量 / 拖拽 / 标签管理保存）。                                                                                                                                                                                                                       |
| 24  | 嵌套详情里右键没反应 / 点结果无反应或越点越多             | 「层数护栏」做在**入口**上（`!isNested` 把菜单项整条隐藏，弹出空盒子）且嵌套层**漏接 `@open-*`** → 同类结果静默无反应、跨类结果再叠一层。修法是把护栏挪到**跳转目标**（详情嵌套的槽位模型，见 开发经验.md 第 5 节）。                                                                                                                                                                                                                                  |
| 25  | 多次跳转后嵌套详情变空（「无图像」）、提示词嵌套多一层    | 换槽只改了 props、**实例没重建** → 详情快照仍钉在旧 id（`current` 变 null → 大图落到「无图像」）；且嵌套实例的跨类结果被**自己**接住又在内部叠一层。修法：嵌套槽加 `:key` 随内容重建 + 嵌套实例改为上抛（见 开发经验.md 第 5 节）。                                                                                                                                                                                                                    |
| 26  | 三级链路第三跳「按钮可用却点了没反应」                    | 目标**已在另一类槽里**时只重新赋值同一个 id：`:key` 不变 → 不重建，叠放顺序也不变 → 仍被上方的槽压着（表现成没反应）。修法：「已在槽里 → 抬到最上」+ 覆盖层 z 栈按打开顺序编号（`z = 50 + 栈内位置 + 1`，给 InlineDialog 60 / 右键菜单 70 留余量）。                                                                                                                                                                                                   |
| 27  | 一批两张图「只关联上一张」（e2e 偶发）                    | e2e mock 图只用 `Date.now()` 播种 → 同毫秒两次调用写出**相同字节**，被应用的 MD5 去重（同内容复用一条记录）→ 第二张图根本没入库。修法：种子改成「序号 + 时间 + 随机」+ 连续重复直接抛错；用例改为断言「无错误 + 两条不同 id + 都非 duplicate」。                                                                                                                                                                                                       |
| 28  | 提示词保存卡住 + release 没日志                           | 保存路径不碰 embedding：卡住来自「单连接锁被长持锁任务占死 + 同步命令占主线程」，长持锁任务（缩略图自愈最典型）把保存一起冻住；`log::*` 在 release 无 sink + 保存路径零埋点 = 现场无日志。修法：锁等待/持锁 >500ms 记 WARN（带调用点与当前持锁者）+ 保存成对埋点 + 日志通道统一 `crate::log_*!`；架构层同轮收口：所有 DB/IO 命令下阻塞池、长任务改「短锁取数据 → 无锁做重活 → 短锁回写」（`#[tauri::command(async)]` 是陷阱，占的是 async 工作线程）。 |
| 29  | 设置页报的向量维度与实际不符                              | embedding 服务自报的 `meta.n_embd` 是模型文件的**声明值**、不是真实输出长度（本机声明 512 / 实测 768）→ 维度构成数值契约时必须**真跑一次数长度**，不能读元数据。                                                                                                                                                                                                                                                                                       |
| 30  | 全屏查看跳到末尾，文件名变成 `—`                          | 跨窗口载荷里的字段取自「当前**已加载**的块」，而顺序快照是全量 id —— 未加载项没人按 id 回填名称 → 载荷里凡来自"已加载集合"的字段，都要配一条**按 id 惰性补全**的通路。                                                                                                                                                                                                                                                                                 |
| 31  | 保存后界面卡死（dev 只报 `Maximum recursive updates`）    | 信号型状态（`revision`）的**订阅者反向播报同一信号**（`notifyUpdated → reportChanged → revision++`）→ 一次内容变化即永久自持循环；Vue 的递归守卫只在 dev 构建生效，release 直接冻结（连日志都停写）。终局修法＝**订阅只做本地重拉 + 内容变化点发无载荷信号 + 页面置脏重拉**。                                                                                                                                                                          |
| 32  | 弹窗内点收藏/安全「界面毫无反应」（要重开才更新）         | 列表是**浅响应**（`shallowRef`）：详情就地改某条对象自己的字段不会触发重渲染，此前靠页面 `replaceItem` 浅赋值**顺带**刷新；事件改成无载荷后这条顺带链路断了 → `touch()` 这类"内容就地变更后显式通知依赖者"的手段必须由浅响应容器的持有者提供。                                                                                                                                                                                                         |
| 33  | 对侧详情停在旧快照（删除态 / 改了标签文案都要重开才更新） | 缓存的键是**对侧实体 id**，其失效点不止「关系变化」：后端按 `is_deleted` 过滤后才返回、对侧字段又直接显示在本侧 —— 删除态与改实体两类变化都改变结果，但都不碰关联表、没人通知缓存；受影响的对侧条目无法精确枚举（只能整池 clear）。收口到 views 层单模块 `src/views/detailEntityInvalidation.ts`（成功侧写法见 开发经验.md 第 8 节）。                                                                                                                 |
| 34  | e2e 按角色取图像，撞上同为 `role="img"` 的索引状态图标    | 同一个 `role` 被两种语义不同的元素共用时，**基于角色的定位与计数都会被污染**：`VecStatusIcon`（`<span role="img" aria-label=…>`）与内容图共用 `img` 角色 → 点击类报 strict mode、计数类比预期多 1（更隐蔽）。修法：给图标换更贴切的 `role="status"`（`aria-label` 仍在），e2e 图标断言改 `getByRole("status", { name })`。                                                                                                                                 |
| 35  | 非法正则把列表拖进重试风暴                                | 恒失败的块必须有「放弃」标记，否则 `ensureRange` 每帧重新拉起（10ms 一次）；用户输入的非法正则优先退化为空结果，而不是沿 IPC 抛错误路径。                                                                                                                                                                                                                                                                                                              |
| 36  | 相似结果页首行缩略图破图（只有「提示词详情关联图」入口）  | 四个入口原先有三种口径（传 asset URL / 传裸磁盘路径 / 不传由结果页自取），裸路径那条把 `D:\…` 当 `<img src>` 直接破图。修法：全部只传 id，两侧取图命令同形（`get_image_thumbs` / `get_prompt_thumbs`）由 `resolveThumbUrls` 统一解析（见 开发经验.md 第 4 节）；破图在 Playwright 里也算「可见」，断言必须看 `naturalWidth > 0`。                                                                                                                      |
| 37  | 右键压缩后详情破图：带 alpha 的 WebP 被写坏了 EXIF 位置   | WebP 要求图像数据块（`VP8`/`VP8L`）紧跟 `ALPH`，元数据放最后。`little_exif 0.6.23` 的 `pre_exif_chunks` 漏了 `ALPH`，把 `EXIF` 插到 `ALPH` 后、`VP8` 前 → libwebp 直接拒绝解码（Pillow 报 `could not create decoder object`，WebView2 里是破图）。只有**带 alpha**（PNG color type 6）的图会中招。修法：不再用它写 WebP，由 `image_service` 按 RIFF 规范自行组装（EXIF 追加到末尾、置 VP8X 的 EXIF 位、补 VP8X、更新 RIFF 长度），并补容器级单测。     |
| 38  | 大 WebP 导入/缩略图/索引慢：全量解码后才缩小              | 旧链路统一 `image::open`（`image-webp` 纯 Rust）解出整幅 RGBA，再 `resize` 到 200 / 1024。改为 WebP 走 libwebp 的**缩放解码**（`WebPDecode` + `use_cropping`/`use_scaling`/`use_threads`），只有非 WebP 或解码失败才回退 `image`。debug 实测 3000×2000 → 200×200：3237ms → 84ms，中间态内存 24MB → ~160KB。lossless 仍逐行重采样（省内存不省 CPU）；重采样器变化会让缩略图/向量有极小差异。                                                            |
| 39  | 新插入引用在保存前预览显示「已删除」                      | 预览用的是已保存 `detail.images/prompts`，草稿里的新 id 没有映射；e2e 只测保存后阅读态，漏掉保存前预览。修法是选择器带回渲染字段 + 草稿 ref overlay，并用正向断言测预览里的原图。                                                                                                                                                                                                                                                                      |
| 40  | 状态栏元素存在却被 Playwright 判 hidden                   | role 和 DOM 都在，但空状态容器无最小宽高，bounding box 为 0。修法给状态节点 `min-w-24 min-h-4`；可见性失败先查 computed style / rect，不要猜。                                                                                                                                                                                                                                                                                                         |
| 41  | 主页拖拽加标签后同侧详情仍是旧标签                        | 拖拽入口只清「对侧详情快照」，漏清本侧 `imageTagsCache` / `promptTagsCache`；详情先开过一次后重开命中旧缓存。修法把失效收口到 `invalidateAfterTagAdd(domain)`，批量与拖拽共用。                                                                                                                                                                                                                                                                       |

---

## 1. 冷启动即弹出「详情弹窗」，及由此引入的「详情数据不加载」问题

### 现象

应用冷启动后，未做任何操作，自动弹出（提示词/图像）详情界面；修好后，打开详情时关联图像、标签等子数据区域又为空、不加载。

### 排查过程

1. 在前端 `main.ts` 的 `router.afterEach`、`App.vue` 的 `onMounted` 追加启动诊断日志。
2. 启动后扫描 `body` 上的 `.fixed.inset-0` 全屏遮罩元素，日志显示启动时确实有弹窗残留。
3. 分析详情组件结构定位「弹窗残留」根因（见下），修复后冷启动不再弹窗；但随即发现详情子数据不加载，进一步定位是修复方案引入的副作用。

### 根因

- 弹窗残留：`PromptDetailModal.vue` / `ImageDetailModal.vue` 以 `<Teleport>` 作为模板根（多根组件），又嵌套多个同样 `Teleport` 到 `body` 的兄弟组件（确认弹窗、图像详情）。此版本 Vue 对这种「多根 + 嵌套 Teleport」的卸载不可靠，卸载时 `Teleport` 节点未随父级移除，残留遮罩表现为「自动弹窗」。
- 数据不加载（修复的副作用）：为修弹窗残留，给详情组件加父级 `v-if="detailOpen"`，组件改为「打开时才挂载」。组件内部原先靠 `watch(() => [props.open, props.initialIndex])` 在 `open` 从 `false→true` 跳变时触发初始化（设 `index`、`loadOrig`/`loadTags`/`loadRelatedImages` 等）。父级 `v-if` 后挂载时 `open` 已是 `true`，该 watch 不再触发，所有子数据加载函数从未调用。

> 说明：Vue 中 `<Teleport>` 只能有一个根节点，`<Teleport>` 本身作为模板根时组件即多根；且 `Teleport` 不支持 `transition`，常造成卸载/动画时序问题。

### 修复

1. 弹窗残留：在父级页面（`PromptPage.vue` / `ImagePage.vue`）给详情组件加父级 `v-if`，强制整体卸载，让含内部全部 `Teleport` 子树的组件在关闭时被彻底销毁。
2. 数据不加载：给「打开即初始化」的 watch 加 `{ immediate: true }`，挂载即执行首次加载：

```ts
watch(
  () => [props.open, props.initialIndex] as const,
  ([open, initIdx]) => {
    if (open) {
      index.value = initIdx;
      syncFields();
      loadOrig();
      loadTags();
      loadRelatedPrompts();
    }
  },
  { immediate: true }, // 组件挂载即初次加载（父级 v-if 强制卸载后依赖此初始化）
);
```

### 后续参考 / 通用约束

- 需要「整弹窗关闭即卸载」的弹窗组件，慎用「嵌套 `Teleport`-到-body」结构；必须用时，用父级 `v-if` 兜底显式销毁整棵子树。
- 任何被父级 `v-if` 强制卸载、且依赖 `open` 从 `false→true` 初始化数据的弹窗组件，初始加载 watch 务必加 `immediate`（或改用 `onMounted` 触发）。
- 排查「组件打开了但子数据为空」时，先确认入口 watch 是否有 `immediate`，不要误以为是后端接口不返回数据。

## 2. Windows「打开本地保存位置」定位到桌面/默认位置

### 现象

图像卡片右键「打开本地保存位置」，Explorer 总是打开到桌面/默认位置，而不是选中目标文件。设置里的「打开数据目录」（直接 `explorer <dir>`）一直正常，唯独带 `/select,` 定位文件时失败。

### 排查过程

1. 拼接 `explorer /select,<full>` 字符串单参数调用 → 失败。
2. 追加调试日志打印解析出的完整路径与存在性（`resolved`/`full.exists()`），路径本身正确、文件存在。
3. 与参考项目 lap（`reveal_path`）对齐后恢复正常，差异集中在两点（见下）。

### 根因/正确做法

Explorer 的 `/select,` 需要单独作为一个参数传入，与路径分开（`arg("/select,").arg(path)`）；且路径中若有正斜杠（数据库 `relative_path` 存 `/`，`Path::join` 会保留），混用分隔符会让 Explorer 回退到默认位置。需将路径统一为反斜杠：`path.replace('/', "\\")`。

```rust
let norm = full.to_string_lossy().replace('/', "\\");
std::process::Command::new("explorer")
    .arg("/select,")
    .arg(norm)
    .spawn()
    .map_err(|e| AppError::Message(format!("打开保存位置失败: {e}")))?;
```

注意：`explorer` 是独立进程（不等待返回值），用 `spawn()` 即可；返回码几乎总是 0，不能靠它判断是否定位成功。

### 后续参考 / 通用约束

- Windows 用 `explorer /select,<file>` 定位文件时：参数必须拆分传（`/select,` 与路径分开），路径必须全反斜杠。
- 排查同类问题时先与参考项目（lap 等）比对参数调用形式，不要先在业务代码里加条件/回退逻辑。

### 续：修完参数后仍「首次只打开目录、第二次才选中文件」

上面的参数修正只解决了「落到桌面」，还剩一个更隐蔽的问题：目标目录**尚无已打开的 Explorer 窗口**时，窗口冷启动是异步的，`/select` 这条选择命令在视图创建完成前发出就被丢弃，于是只打开目录、不选中；窗口已存在时命令派发给现存视图，所以第二次必中——「第一次到目录、第二次到文件」正是这个竞态的特征。

结论：**不要用命令行协议做「定位并选中」**，改走 Shell 官方入口 `SHOpenFolderAndSelectItems`（Electron 与 tauri-plugin-opener 都用它，后者还在 `ERROR_FILE_NOT_FOUND` 时回退 `ShellExecuteExW`）。要点：

- 调用线程必须先 `CoInitializeEx`；只有返回 `S_OK`（本次完成初始化）才配对 `CoUninitialize`，`S_FALSE`/`RPC_E_CHANGED_MODE` 表示线程上已有别人的初始化，不能卸。
- 进 Shell 之前必须先把路径分隔符归一化为反斜杠：数据库 `relative_path` 存 `/`，`Path::join` 会保留，混用分隔符会让 `ILCreateFromPathW` 直接返回 null（与 `explorer` 回退默认位置同源，坑换了层皮还在）。归一化只做一次，兜底路径复用同一份结果。
- 父目录 PIDL 与文件 PIDL 都要 `ILCreateFromPathW` 生成、`ILFree` 释放；PIDL 只引用路径字符串，两者必须同生命周期（本项目用 `OwnedItemIdList` 同结构体持有）。
- 失败要有兜底（本项目保留 `explorer /select,`，最差仍是打开目录）并记 WARN——这次终于能拿到 HRESULT，不再像 `explorer` 那样返回码恒 0、无法判断成败。

实现见 `src-tauri/src/infra/shell_explorer.rs`：`reveal_in_explorer`（定位并选中，供 `open_image_location`，三处右键共用）与 `open_in_explorer`（只打开目录，供「打开数据目录」）；两者都用 Shell API，失败才回退 `explorer`。

## 3. tauri-specta 集成：BigInt 绕过方式错误与前端迁移

### 现象

集成 tauri-specta 自动生成 TS 绑定时，导出报「BigInt 类型禁止导出」错误；为绕过限制把一批业务类型从 `usize`/`i64` 改成 `i32`，引入 16 个编译错误并造成大范围返工；后续把 i32 还原为原始类型时又出现残留；前端迁移阶段还有若干类型不兼容报错。

### 根因与教训

1. **猜 API 而非查文档**：逐字段加 `#[specta(type = Number)]` 是字段级覆盖手段，但官方对「BigInt 类型导出」的推荐方式是 Builder 级配置 `dangerously_cast_bigints_to_number()`，一行全局生效、业务类型零侵入。为绕过导出限制去修改运行时类型（usize→i32）是本末倒置——类型应服务运行时语义，不应为绑定导出让路。
2. **rc 版本文档不可用时读源码**：docs.rs 对 rc 版本经常构建失败（rc.25 即失败）。可靠途径是让 cargo 下载宏 crate（启用对应 feature 后），直接读本地 registry 里的宏源码——`Event` derive 的命名规则（默认类型名 kebab-case）与 `#[tauri_specta(event_name = "...")]` 属性就是读源码确认的。
3. **确认默认行为再选型**：`ErrorHandlingMode` 默认是 `Result`（判别联合 `{ status, data/error }`），与项目既有 try/catch + toast 模式不匹配；两种模式都官方支持，选 `Throw`（Promise reject）迁移量最小。决策前先查 enum 的 `#[default]`。
4. **replace_all 批量替换有遗漏风险**：用 `id: i32,`（带逗号）模式还原时漏掉了 `id: i32)`（右括号）形式的 9 处。批量替换后必须 `rg` 全局扫描确认清零，不能只看编译通过（此处 i32 传 i32 恰好能编译）。
5. **编辑事故残留会伪装成新问题**：还原过程中发现此前编辑事故写入的字面 `` `n `` 字符残留在两个 `restore_all` 函数中（还丢了 `?` 与右括号），排查时先排除文件本身被污染的可能。
6. **前端迁移的机械差异**：bindings 命令是**位置参数 + camelCase**（内部组包 snake*case 对象）；模板字符串拼命令名（`` `add*${domain}\_tag` ``）必须改为 bindings 函数分派；本地重复类型定义应删除并从 bindings 导入（api 层用 re-export 保持下游别名兼容）；后端 `Option<T>`字段导出为`T | null`且可能带`?` 可选标记，组件 props 逐层传播时要同步兼容。

### 后续参考 / 通用约束

- 遇到 specta 导出限制，先查 Builder 配置（`dangerously_cast_bigints_to_number` / `error_handling` 等），禁止为绑定导出修改业务类型。
- 批量类型替换后必须全局 `rg` 扫描验证清零；「编译通过」不等于「替换完整」。
- 集成新库前用三处交叉确认 API：docs.rs 版本页 → Builder 源码 → 宏 crate 源码；不猜 API。
- 修改命令签名后重新跑 `pnpm dev` 重新生成 `src/bindings.ts`，`vue-tsc` 会立即报出所有失配调用点——这正是类型安全绑定的核心价值。

## 4. e2e 失败排查：完整控制台输出才有报错行数，error-context.md 只有页面快照

### 现象

e2e 用例失败时，只读 `test-results/*/error-context.md` 定位——里面只有失败时的页面 ARIA 快照（且可能只有一两行），
**没有报错行号与调用日志**，导致反复猜测失败在哪一步。

### 根因与正确做法

`error-context.md` 是给「页面状态」参考的；**报错行数、调用日志（如「元素被某遮罩拦截 pointer events」的具体细节）
都在 playwright 的完整控制台输出里**。排查必须看运行命令的完整输出文件（如 `pnpm e2e > x.log 2>&1` 后读 x.log），
不要只看 error-context.md，也不要用 grep/head 截断输出。

### 后续参考 / 通用约束

- e2e 失败排查顺序：先读完整控制台输出（定位报错行 + call log），再按需看 error-context.md 的页面快照。
- 输出里有「`<div ...> intercepts pointer events`」类信息 = 点击被别的元素遮挡；有「waiting for ...」= 元素未出现。

## 5. e2e 同 worker 用例间残留 UI 状态：上一用例的弹窗挡住下一用例

### 现象

同一个 spec 文件里前一个用例结束后，后一个用例一开头点击侧边栏导航就超时——完整控制台输出显示
`<div class="fixed inset-0 z-50 ...">intercepts pointer events`：上一用例结束后**详情弹窗仍开着**（应用状态在
worker 内跨用例保留），其全屏遮罩挡住了后续所有点击。

### 根因与正确做法

worker 级 fixture 的应用实例跨用例共享，UI 状态（打开的弹窗）不会自动复位。复位统一放在 `e2e-helpers.ts` 的
test 级 `page` fixture 里：**每个用例开始前 reload 一次**（数据都在库里，重载无副作用），用例内不要自行 reload；
**worker 首个用例跳过 reload**——全新实例无残留，且 reload 会打断初始加载中的 IPC 请求
（ERR_ABORTED + 「Couldn't find callback id」回调失联），可能让后续 invoke 挂起。

### 后续参考 / 通用约束

- 同文件的多个用例共享同一应用实例：写用例时默认「上一用例可能残留打开的弹窗/状态」，但复位由 `page` fixture 统一处理，用例内不要重复 reload。
- 首个用例不要 reload：全新实例无残留，强行 reload 反而撞上初始加载导致回调失联。
- 排查时若 call log 出现 `intercepts pointer events`，先找是谁的遮罩（常见：上一用例没关的弹窗、未消失的 toast）。

## 6. pm 备份导入 dev 失败 release 正常：vite chokidar 监听句柄挡住数据目录改名

### 现象

`pnpm dev` 下导入 pm 备份必失败，报「备份原数据目录失败……拒绝访问 (os error 5)」；
`pnpm release` 后导入正常，且 release 在**有数据、缩略图显示中**时连续导入也正常。
paim.log 显示失败点固定：让位改名 `paim-data → paim-data_<时间戳>` 被拒
（`pm_backup_service.rs` 的 `std::fs::rename`）。关闭 VS Code/ZCode 后复现依旧。

### 排查过程

1. 对比 dev/release 导入代码路径：**零分叉**（整个导入路径无 `debug_assertions` 分支）。
2. 对比解压目录：`create_temp_dir` 用的是系统临时目录（`std::env::temp_dir()`），
   两个构建完全一致——且**失败发生在解压之前**（改名先于 `create_temp_dir`），解压目录排除。
3. 排除孤儿进程（tasklist 无 paim.exe）；排除 webview 显示句柄假设（release 有数据时二次导入正常）。
4. **LockHunter 查看 `paim-data` 的锁定进程**：`node.exe` 持有 paim-data、images、thumbnails
   等大量目录句柄——即 `pnpm dev` 拉起的 vite dev server。

### 根因

vite 的 chokidar 默认**递归监听项目根**（仅默认排除 .git/node_modules），数据目录 paim-data
在监听范围内。`pnpm dev` 运行期间 node.exe 一直持有 paim-data 内目录句柄，而导入的
「整目录改名让位」要求无任何进程持有目录树内句柄 → rename 被 os error 5 拒绝。
release 没有 vite 进程所以正常；「关编辑器无效」是因为监听者是 pnpm dev 的子进程，不是编辑器。

### 修复

`vite.config.ts` 的 `server.watch.ignored` 从黑名单改为**白名单函数**：仅监听前端运行所需
（index.html + src/ + public/），其余一律忽略。注意 package.json 随之不再被监听，
改版本号后需手动重启 vite。

### 后续参考 / 通用约束

- 「整目录改名」类操作（如数据目录让位）要求无任何进程持有目录树内句柄；失败时先查占用者，
  LockHunter / 资源监视器「关联的句柄」可直接列出进程名，不要靠猜。
- dev 环境此类占用最先怀疑**开发工具链自身**：vite chokidar、tauri CLI、编辑器 watcher——
  它们以子进程形式随 dev 常驻，关掉编辑器不等于解除占用。
- vite 项目里的数据/产物目录要么移出项目根，要么在 watch.ignored 中排除；白名单（ignored
  传函数）比黑名单更省心，新顶层目录自动豁免。
- pm 备份导入的解压目录在系统临时目录（`create_temp_dir`），与 `db::temp_dir` 无关；
  db.rs 曾有「备份导入解压」的误导注释（已更正），排查前先核对实现而非注释。

## 7. e2e mock 竞态：异步测试缝返回后必须等 UI 证据

### 现象

`pnpm e2e` 全量跑时 05 号 spec（标签自动补全）间歇失败：上传弹窗点「确定」后不关（textarea 一直
visible 到用例超时）；单跑失败文件/单用例（`--grep`）始终通过。

### 排查过程

1. 给 `e2e-helpers.ts` 的共享 helper 加分步 `[step]` 日志（弹窗打开/选中 mock 图/填提示词/点确定/弹窗关闭），失败时把当前 toast 文本与页面可见文本快照 dump 进 paim.log（`[diag]` 行）。
2. 对比 01 用例的写法定位：01 点「选择图像」后**等待文件名出现在预览列表**再提交，共享 helper 缺这一步。

### 根因

`select_images` 测试缝是异步 invoke，helper 点「选择图像」后不等返回就点「确定」→ `files` 仍为空 →
走「请先选择图像」分支 → 弹窗不关。整文件跑时应用负载高、invoke 更慢，所以只在全量跑复现。

### 修复

`uploadImageWithPrompt` 补「预览列表出现 `e2e-upload.png`」等待断言（对齐 01 用例写法），消除竞态；
分步 `[step]` + `[diag]` 现场 dump 长期保留（噪声靠 `PAIM_E2E_LOG_LEVEL` 控制）。

### 后续参考 / 通用约束

- e2e 共享 helper 依赖异步测试缝时，等 UI 证据再走下一步，不要假设 invoke 已返回。
- 「全量才失败、单跑必过」先怀疑竞态：负载放大了异步间隔，让「碰巧先返回」的假设失效。

## 8. e2e 全量偶发「页面消失」：webview 被销毁重建，不是 renderer crash

### 现象

全量跑时另一类偶发失败：上传成功但打不开图像详情——`[diag]` 显示断言在 **0.8s 即失败**
（timeout 设了 5s 根本没等）、`page.evaluate` 读 body 失败——页面上下文已不存在。
单 worker 从未复现。

### 排查过程

先后怀疑 renderer crash 并加了 `page.on("crash")` 自愈监听；再次复现时**无 crash 事件**，
crash 假设被推翻。

### 根因

断言远小于 timeout 即失败 + evaluate 失败 = 页面上下文没了；无 crash 事件说明不是 renderer crash
（crashed 状态会派发），而是 **wry/WebView2 对渲染进程失败的处理——webview 被销毁重建**，
旧 CDP target 直接消失，旧 Page 引用报废。多 worker（4 个 WebView2 并行）高负载下偶发。
reload 旧引用救不了；根治需动态 page 引用（Proxy 转发 + 从 `browser.contexts()` 重找新页面），
本次决策不做，接受「全量偶发一红、单跑必绿」。

### 修复

crash 监听保留作保险（对真 crashed 且 target 还在的场景有效），已知对销毁重建型无效；
排查决策沉淀到 `docs/e2e测试.md`「失败排查」：全量失败先单跑失败文件，单跑通过 = 并行环境偶发，
不算回归、不追查。

### 后续参考 / 通用约束

- 断言立即失败（远小于 timeout）+ evaluate 报错 → 先查页面是否还在，不要先怀疑元素/数据。
- 无 crash 事件 + 页面立即 closed → 往 webview 被销毁重建方向查；真 crash 会派发 `page.on("crash")`。
- 「全量失败、单跑通过」先单跑再下结论，判为环境偶发就不改代码（规则见 docs/e2e测试.md）。

## 9. 工具链约束：格式化只用 oxfmt，独立测试配置的假设要随代码演进

### 现象与根因

1. **格式化器用错**：`npx prettier` 装了全局版（printWidth 80），把 e2e-helpers 整个重排成
   无关 diff。e2e 和前端项目的格式化工具是 oxfmt（`pnpm format:ui`）。
2. **vitest 解析失败**：独立 `vitest.config.ts` 当初假设「被测文件全用相对导入」所以没配
   `@` 别名；后来被测文件引入 `@/utils/logger`，`pnpm test:ui` 立即解析失败——独立测试配置
   与 vite 主配置的隐含假设要对齐（补 `resolve.alias`）。

### 后续参考 / 通用约束

- 前端和 e2e 格式化只用项目 `pnpm format:ui`（oxfmt），不要 npx 其它格式化器。
- 新建「独立于主配置」的配置文件（vitest/tsconfig 分包等）时，逐项核对从主配置继承的假设
  （别名、define、插件）；主配置演进时同步复核。

## 10. 数据到了却一张卡片都不渲染：`shallowRef` 原地改写不触发子组件更新

### 现象

`pnpm dev` 下图像页与提示词页都不出卡片，右侧滚动条也拖不动（不是骨架屏、是彻底空白）。日志显示数据层完全正常：`[list_prompts_page] … items=200 total=525`、`[PagedBlocks:prompt] 块到达 items=200 total=525`、`reload 首屏结束 total=525 items=525 firstItemLoaded=true`；但拖动滚动条只反复出现 `ensureRange {start:0,end:17}`，`start` 恒为 0——说明滚动容器自身高度是 0。

### 根因

`usePagedBlocks` 的 `items` 是 `shallowRef<Array<T | Placeholder>>([])`。原实现把块内容**原地写回同一个数组**（`arr[start+i] = list[i]`、`arr[i] = placeholder()`），随后 `triggerRef(items)`。

`VirtualGrid` 是子组件，`rowCount` / `totalHeight` / `visibleItems` 都由 `props.items` 计算。Vue 判定子组件是否更新看的是 **prop 的引用是否变化**：沿用同一个数组时，即使 `triggerRef` 让父组件重渲染，传下去的还是同一个引用，子组件不会重新计算 → `totalHeight` 恒为 0 → 一张卡片都不渲染、滚动条无可滚动区间。（外层 `watch(pageItems)` 反而会被 `triggerRef` 触发，所以缩略图等副作用照常执行，更容易误判为「数据没问题」。）

### 修复

`usePagedBlocks.ts` 内统一走 `commit(next)`（`items.value = next`）：

- `resize` / `applyBlock` / `clearBlockSlots` / `replaceItem`：先 `items.value.slice()` 造新数组再写，最后 `commit`。
- `reload`：`commit(items.value.map(() => placeholder()))`，保留旧长度以撑住高度（KeepAlive 恢复滚动位置需要）。
- 删除已无用的 `triggerRef` 引入。

### 通用约束

- 用 `shallowRef` 持有「要传给子组件做计算的集合」时，**整体换新数组**（`items.value = next`），不要原地改 + `triggerRef`；就地更新只对「本组件模板直接消费」的浅层数据安全。
- 「数据日志正常但 UI 空白」优先怀疑**引用身份**而非数据内容：对照检查子组件里由 `props.xxx` 派生的计算量（高度、计数、切片）是否恒为初始值。
- 排查这类问题的顺序：先确认数据到达（后端/组合式函数日志）→ 再确认渲染层输入（`props.items.length`）→ 最后才是模板条件与插槽。

## 11. 万级压测图像页「未响应」的 SQL 根因：相关子查询计划退化

### 现象

万级压测（图像 10000 / 提示词 10000）下，切到图像主页窗口立即「未响应」，约 3~7 分钟后自行恢复；
提示词页一切正常。修复计数 SQL 后「初切正常、滚动又卡」——后经日志对账证实是同一个卡死，并非新问题。

### 排查过程

1. CDP（`--remote-debugging-port=9222`）探测：渲染进程 JS 存活（evaluate 16ms 返回、
   `callbacks.size=5` 无挂起 IPC）——排除前端忙循环与 IPC 挂起。
2. `tasklist /V` 两次采样：paim.exe 状态 Not Responding、CPU 时间 10 秒涨 11 秒——
   **宿主主线程忙等**，任务跑完窗口自动恢复（非死锁、非死循环）。
3. 换 `pnpm dev` 复现 + `paim.log` 分步日志：`reloadBlocks 完成 353ms` 之后
   `loadSpecialCounts 完成` 永远没出现——卡死点钉死在 `imageSpecialCounts` 命令内部。
4. SQLite 副本分步计时：带 `JOIN prompts` 的相关子查询 **151 秒**，其余子查询全部毫秒级，
   且索引齐全——查询计划退化，不是缺索引。

### 根因

逐行相关子查询 `(SELECT COUNT(*) FROM prompt_image_relations pir JOIN prompts p
... WHERE pir.image_id = i.id)` 在万级数据上计划退化（release 口径 151s；debug 构建
SQLite 无优化再放大到 406s）。同一个写法在 `prompt_id` 方向实测 24ms、`image_id` 方向 151s——
退化与否取决于 SQLite 的计划选择，**索引齐全不代表安全**。

### 修复

SQL 统一改写：计数用派生表聚合（先 `GROUP BY image_id` 再 `LEFT JOIN`），151s → 90ms，结果一致；
筛选用 `IN` / `NOT IN` 不相关子查询（物化一次），96ms / 33ms。两域（image/prompt）写法完全对称。

### 后续参考 / 通用约束

- **计数/存在性判断禁用相关子查询**：计数用派生表聚合、筛选用 `IN` / `NOT IN`。
- **对称结构优先**：同一逻辑在两个域必须同一种写法；相关子查询「碰巧快」的域也要改，
  对称才能降低认知成本、避免「修一份漏一份」。
- 分步计时定位慢 SQL：把复合查询拆成单分支在只读副本上计时，慢点一目了然；结果一致性用
  新旧写法各跑一遍比对。

## 12. 万级卡死的架构根因：同步 Tauri 命令占主线程

### 现象

与第 11 节同一次事故的另一面：即使 SQL 只有几十毫秒，慢命令执行期间窗口也会冻结——
问题不只在 SQL 本身。

### 根因

Tauri 2 的同步命令（`#[tauri::command]` 不加 `async`）**在宿主主线程执行**，慢 SQL 占住
主线程 → 消息循环停摆 → 窗口「未响应」。这不是偶发事故，是「查询命令无隔离」的必然结果。
「窗口未响应」= 宿主主线程消息循环停摆；渲染进程 JS 存活（CDP 可 evaluate）不能排除宿主卡死。

### 修复

`BkDb` 改 `Arc<Mutex<Connection>>`（拆出 `db::open_connection` 供备份导入取裸连接），
新增 `commands::db_blocking`（async + `spawn_blocking`），图像/提示词两域对称迁移 13 个
查询/自愈命令到后台线程。此后即使 SQL 再退化，窗口也只会「慢」，不会「未响应」。
（第 28 节把这条约定推到全量：**所有** DB / 文件 IO 命令都下阻塞池，`db_blocking` 也搬到了
`infra::db::blocking`，见下方修正。）

### 后续参考 / 通用约束

- 同步 Tauri 命令在主线程执行；任何可能超过几十毫秒的命令（查询、写库、文件 IO、缩略图处理）
  一律 `async fn` + 阻塞池。**「写命令毫秒级可留主线程」的前提是错的**（单连接锁上「毫秒级」不成立，
  锁被长任务占住时写命令同样要等），第 28 节已把写命令一并迁移；另注意
  `#[tauri::command(async)]` **不是**正确答案（它把同步函数体塞进 async 任务，占的是 async 工作线程）。
- 判别「未响应」的顺序：`tasklist /V` 看窗口状态 → 线程级 CPU 采样区分忙等/死锁 →
  分步日志定位到具体命令。
- 改 `BkDb` 包装结构时，新建库取裸连接的路径走 `db::open_connection`，不要再拆 `BkDb.0`。

## 13. 压测诊断三课：paim.log 0 字节、修复未生效的识别、伪故障

### 根因与正确做法

1. **paim.log 0 字节 ≠ 日志系统坏了**：前端 logger 有 `import.meta.env.DEV` 门，
   `tauri build --debug` 产物按生产模式构建（DEV=false），前端日志全 no-op；后端是两套日志——
   终端输出走 `tauri_plugin_log`，写文件的 `infra::logging` 只有 `log_msg` 与备份服务调用。
   压测/性能诊断必须用 `pnpm dev`（DEV=true）跑，分步日志才会落盘。
2. **「修了但没生效」的识别靠对账**：dev 实例没编进修复时，日志冲刷出
   `loadSpecialCounts 完成 405990 ms`（151s × 2.7，SQLite O0）——与修复后的 90ms 对不上。
   「初次切页看起来正常」是渲染进程独立绘画的错觉（主线程其实一直卡着），**日志时间戳/耗时对账是唯一可靠手段**。
3. **分步日志判读**：每个步骤「开始/完成」成对埋点，哪条「开始」没有对应「完成」嫌疑就在哪；
   卡死期间 `log_msg` 同步命令在主线程排队，日志延迟落盘但顺序不变，恢复后集中补写出来。
4. **布局伪故障**：首位组 500 个标签把卡片区整个挤出视口（即使收起筛选区），现象是「只看到标签
   看不到卡片」，极易误判为渲染/数据问题——先确认视口内布局，再怀疑数据层。

### 后续参考 / 通用约束

- 排查「卡在哪一步」最快手段：给关键链路加成对的开始/完成耗时日志（前端日志只在 `pnpm dev`
  下可用，规划复现方式时先确认这一点）。
- CDP 只读观测边界：`window.ipc.postMessage` 不可写不可配置，hook 不可行（非严格模式下赋值
  静默失败）；`__TAURI_INTERNALS__.callbacks.size` 可读，用于判断 IPC 是否挂起。
- 改动「自以为已生效」前，先从日志里找到新旧实现的耗时差异对上号，再下结论。

## 14. 同一逻辑两份实现，修复只改一份：特殊标签「不显示 + 统计一直转」

### 现象

统计弹窗的计数 SQL 修复后，图像页特殊标签仍然不显示，点统计按钮一直「正在统计」——但窗口不再冻结。

### 根因

特殊标签计数有**两份实现**：`statistics_service`（统计弹窗）已修，
`image_service::special_counts`（图像页筛选区）还是慢 SQL。它跑在后台线程（架构改造生效，
所以窗口不冻结了）但要跑两分多钟，期间**占着 BkDb 单连接的锁**，把统计弹窗等后续命令全部堵在队列里。
一个未修的慢命令，表现为另一个功能「卡住」。

### 修复与教训

- 两份实现统一为同构写法；prompt 侧对称核查时又发现同款旧写法（`IMG_COUNT_SQL` 相关子查询），
  一并统一为派生表聚合 + IN/NOT IN 筛选。
- **同一逻辑多份实现是「修一份漏一份」的温床**：发现重复实现时应立即收敛为一份（或至少同构对称），
  并全局搜索同类模式再收尾。
- 排查「A 功能好了、B 功能坏了」：先查两者是否共享资源（这里是单连接的 Mutex 锁），
  慢占用者会把排队者一起拖死。
- 顺手排雷：特殊标签「筛选」（点「未引」/「多引」后分页查询里的逐行过滤）用的是同一个慢模式，
  即使计数修了，筛选一点击照样分钟级——修复要覆盖同一模式的所有使用点，不只看报错的那一处。

## 15. 批量重构的遗漏与类型收尾（BkDb Arc 化 + 卡片字段投影）

### 现象

`BkDb` 从 `Mutex<Connection>` 改 `Arc<Mutex<Connection>>` 后，编译错误分两轮才清完
（第一轮 1 处、第二轮测试里又冒出 2 处）；卡片投影（ImageCard/PromptCard）落地后
vue-tsc 又报 3 处类型失配。

### 根因与教训

1. **grep 单行模式漏跨行调用**：`db::init(...).0\n.into_inner()` 跨行的调用点没被单行 grep
   覆盖。重构后要用能跨行的模式（`rg -U`）或分多个模式扫描（`BkDb(` / `into_inner` / `db::init(`），
   并以编译器为准收尾，不能只扫一遍就宣布清零。
2. **同文件并行 Edit 相互覆盖**：同一轮对同一文件发两个编辑，后一个会覆盖前一个
   （import 被吃掉一次）——同文件的编辑必须串行。
3. **投影类型改造的三类固定漏网点**：① 命令层的同步命令签名（它们不在 `db_blocking`
   批量迁移清单里，最容易漏）；② 事件载荷类型（列表项 = Card、命令返回的全字段 = 原类型，
   update/replaced 两种 emit 要区分）；③ 组件里局部手写的 interface 应换成 bindings 导入，
   手写类型会漂移（漏字段、假字段）。
4. **排序/搜索语义对齐显示口径**：`fileName` 排序原来 `ORDER BY stored_name`（落盘名 `{id}{ext}`），
   用户看到的是 `file_name`——排序键、搜索字段应统一按显示口径，配套迁移部分索引。

### 后续参考 / 通用约束

- 批量重构的收尾顺序：全局多模式扫描 → cargo check/build（编译器找漏网）→ 全量测试；
  「编译通过」不等于「替换完整」（同类型恰好兼容的调用点编译器不报错）。
- 改列表投影类结构时，同步列出「命令签名 / 事件载荷 / 局部 interface / 排序索引」四个检查面逐一过。

## 16. 掉盘恢复后 bindings 静默缺新命令（cargo 指纹损坏 + 文件级部分回滚）

### 现象

新增 `get_log_level`/`set_log_level` 命令并完成全部源码改动后，`pnpm gen:bindings`
成功退出，但 `src/bindings.ts` 里没有新命令，vue-tsc 报 `Property 'getLogLevel' does not exist`；
删掉整个 `target/` 重跑 `pnpm check` 依旧。期间 D: 盘经历了一次掉线-恢复
（写入 ENXIO → 重启后变 RAW → chkdsk 修复）。

### 根因（两个独立问题叠加）

1. **cargo 构建指纹损坏**：掉盘时正逢 link 阶段，恢复后文件的 mtime 被 chkdsk 还原，
   cargo 依据 mtime 误判「产物比源码新」直接复用旧 exe（1.62s 秒过、无 Compiling 行）——
   exe 实际是改动前的二进制，bindings 自然导不出新命令。`cargo clean -p <主crate>` 强制重编即解。
2. **文件级部分回滚**：掉盘时段的编辑被 chkdsk 按文件随机回滚——`logging.rs` 的命令定义存活，
   `lib.rs` 的 `collect_commands`/`collect_events` 注册丢失。编译照常通过（未注册的命令只是
   无人引用），没有任何报错，只有 bindings 缺失这一个静默信号。

### 教训与修复

- **磁盘异常恢复后，构建产物不可信**：先 `cargo clean -p <主crate>` 再 build；验证靠
  `grep 新符号 src/bindings.ts` 有输出，不靠「gen:bindings 退出码 0」。
- **逐文件核对本轮改动**：用 `jj st` / grep 把本轮改过的每个文件过一遍是否仍是预期内容
  ——回滚是按文件咬的，编译通过不代表改动完整。
- **改 tauri-specta 注册后必须 grep 复核** `collect_commands`/`collect_events` 里有新条目——
  注册遗漏是「编译通过但功能不存在」的盲区，与掉盘无关，平时也应作为固定收尾步骤。
- 辅助链路（`gen-bindings.mjs`、e2e 的 exePath）对 target 位置的假设要与环境一致：
  本仓 target 在 workspace 根（根目录 Cargo.toml 是 workspace 根），曾依赖
  `CARGO_TARGET_DIR` 掩盖错误兜底路径，环境变量删除后即暴露。
  （2026-09-26 起该变量**重新启用**为 Machine 级 `D:\cargo-shared-target`（多项目共用 target）；
  上面两处辅助链路都已按 `process.env.CARGO_TARGET_DIR ?? <项目根>/target` 解析，
  环境再变只动环境变量即可，不必改代码。）

## 17. 孤儿文件扫描把所有文件误判为孤儿：路径比较的两个必对项

### 现象

设置页「清理孤儿文件」功能，第一次点"扫描"就把所有原图像都标记为孤儿、执行"导出并删除"后全部被导出到目录里——等于**把用户正常数据全搬走了**。

### 排查过程

两次独立 bug，修完一个才暴露下一个：

1. **基准目录错**：`walk_files` 返回相对 `images_dir` 的路径（如 `202401/xxx.png`），DB 存的是相对 `data_dir` 的路径（如 `images/202401/xxx.png`），两边基准不同，差集里永远匹配不上 → 全部成孤儿。pm 的 `getAllFiles(dir, baseDir)` 签名就是双参数，baseDir 明确传 dataDir；我初版写成单参数只传了 imagesDir。
2. **Windows 反斜杠**：改成双参数后仍然全部孤儿——`PathBuf` 在 Windows 上 `to_string_lossy()` 输出 `images\202401\xxx.png`，DB 存的是正斜杠 `images/202401/xxx.png`，字符串比较永远不相等。pm 有显式 `.replace(/\\/g, "/")` 一行，我又漏了。

### 根因

磁盘路径与 DB 路径做集合差集前，**必须统一两个维度**：

- **基准目录**（路径前缀从哪一级开始省）
- **分隔符**（Windows `\` vs 跨平台 `/`）

任一维度不一致，差集结果就是垃圾。这两个都是"看起来理所当然但容易漏"的隐式假设——DB 的存储格式有明确约定（见 image_service::create_image 写的 `format!("images/{yyyymm}/{stored_name}")`），但磁盘遍历返回的路径格式由 OS 和语言库决定，不会自动对齐。

### 修复

`walk_files` 签名改为 `walk_files(dir, base_dir)`（对齐 pm），内部 `path.strip_prefix(base_dir)` 后立即 `replace('\\', "/")`，返回类型从 `Vec<PathBuf>` 改为 `Vec<(String, PathBuf)>`——rel 是已转正斜杠的 String，绝对路径另存一份供后续文件操作使用。

### 后续参考 / 通用约束

- **路径比较先统一格式**：凡是"磁盘 vs DB"或"两个来源的路径字符串做匹配"，先过两个检查：基准目录对不对、分隔符是不是都 `/`。
- **参考项目对齐时签名要抄全**：pm 的 `getAllFiles(dir, baseDir)` 两个参数有明确分工，不能简化成一个；简化往往就是丢掉了关键的格式约定。
- **写完功能先小样本验证**：这次没做——直接在真实数据目录上跑了，代价是把全量数据导出了一遍。新功能涉及文件操作时，先用 `temp/test/` 或临时数据目录验一次再上真实数据。

## 18. 全屏查看器的窗口过渡：下沿跳动 / 退出多一步「伪全屏」

### 现象

在详情弹窗（图像详情 / 提示词详情）里双击大图进全屏查看，点 ✕ 返回后下层详情弹窗的下沿会「跳」一下（先按较大高度排版，再被收缩后的窗口挤回去）；进入全屏时看不出来，只有返回时可见。改成「先还原窗口、再露出弹窗」后跳动消失，但退出又多了一步**伪全屏**：画面是「黑底 + 顶部一栏」，持续约 0.3~0.4s。

### 排查过程

1. 在查看器的进入/退出路径埋点，记录视口与窗口状态（`[Fullscreen] enter-before / enter-after / exit-before / exit+300ms`）。
2. 日志显示窗口几何**精确还原**：`enter-before inner=1920x1057` 与 `exit+300ms inner=1920x1057` 完全一致；两者"不一样"的只是全屏中的 `1920x1080` —— 正好差一个任务栏高度（23px）。
3. 于是把注意力从「窗口没还原」转到「还原过程中谁先露出」：✕ 触发后查看器立即卸载，详情弹窗马上在**仍是 1080 的视口**下渲染，约 370ms 后窗口才收缩到 1057 → 面板重新排版一次，这一次才被看见。
4. 修掉跳动后复测，残留的就是那个「黑底 + 顶栏」帧——它同样是窗口过渡的产物（装饰先回来、客户区尺寸后更新），说明问题不在「谁先露出」的时序编排上。

### 根因

Windows 退出全屏**不是原子操作**：先恢复窗口装饰（标题栏出现），再套用最大化布局（客户区 1080 → 1057），而 WebView 的客户区尺寸更新还要更晚一帧。只要主窗口参与全屏状态，退出时必然有一段「装饰已回来、客户区还是旧尺寸」的过渡期；应用只能选择**这段过渡期显示什么**：显示查看器是「黑底 + 顶栏」，显示下层弹窗是「下沿跳动」，锁面板几何则下层其它元素照样随视口漂移。跳动的放大器是详情弹窗面板用 `h-[85vh]` + 居中排版（85vh 差约 20px，居中后下沿约 10px）。

注：本次 `isFullscreen()` / `isMaximized()` 返回 `null` 不是 API 坏了，而是收敛后的 capabilities 里没有 `core:window:allow-is-fullscreen` / `allow-is-maximized`，IPC 被 ACL 拒绝；诊断改用 `window.innerHeight` + 面板 `getBoundingClientRect()` 即可，不必为此加权限。

### 第一次修复（不彻底）：把「露出」推迟到窗口还原之后

`ImageFullscreenViewer.vue` 改为「`setFullscreen(false)` → 等布局稳定（`waitWindowSettled`：resize 停 80ms、超时 500ms 兜底）→ 再 `emit("close")`」。下层弹窗确实不跳了，但伪全屏帧取而代之——**过渡期本身没消失，只是换了内容**。（该实现与 `windowSettle.ts`、全部临时埋点已在最终修复中删除。）

### 最终修复：查看器独立成窗口，主窗口全程不动

新增 `image-fullscreen` 窗口（`commands/image_fullscreen.rs`）：全屏 + 无装饰 + 隐藏创建，按需创建后复用（`hide` / `show`）。两个详情弹窗不再内嵌查看器，改为 `open_image_fullscreen({ items, index })` 把「列表快照 + 起始索引」交给后端：

| 命令                     | 调用方     | 职责                                   |
| ------------------------ | ---------- | -------------------------------------- |
| `open_image_fullscreen`  | 主窗口     | 存载荷 + 通知已有窗口；首次则隐藏创建  |
| `mount_image_fullscreen` | 查看器窗口 | 挂载时取载荷（首次创建路径，事件必丢） |
| `show_image_fullscreen`  | 查看器窗口 | 应用载荷并渲染完成后露面               |
| `close_image_fullscreen` | 查看器窗口 | 隐藏窗口 + 聚焦主窗口                  |

进入/退出都只是「另一个窗口显示/隐藏」：主窗口与详情弹窗从未被改尺寸，退出即原样露出，**没有任何过渡帧**。前端侧反而更简单：查看器不再需要 `setFullscreen`、等待稳定与 capture 拦截下层键盘，`core:window:allow-set-fullscreen` 也随之从 capabilities 移除。

### 后续参考 / 通用约束

- **「叠一层盖住下层」解决不了窗口级过渡**：装饰与客户区尺寸变化发生在 WebView 之外，网页只能盖住客户区，标题栏那一段永远露着。
- 要「占满整屏 + 退出零过渡」，只能让**主窗口不参与全屏状态**（独立窗口）；同一窗口内做文章只是挑选过渡期显示什么。
- 排查「跳动 / 闪烁」先分清是**几何没还原**还是**时序错位**：对账两个时点的实际尺寸（本处 1057 == 1057）即可快速分开，避免误改窗口还原逻辑。
- 独立窗口的载荷交接必须覆盖两条路：**首次创建**（页面尚未挂载，事件必丢 → 需要可取回的 getter）与**复用窗口**（事件推送）；两条路收敛到同一个 `apply()`。
- 复用窗口要「先应用新载荷并渲染，再 `show()`」，否则会闪一下上一次的内容。
- 跨窗口传参不要依赖 URL query（`WebviewUrl::App` 收的是路径，`?` 能否保留取决于内部解析）：用窗口 label 分流（`src/main.ts` 按 `getCurrentWindow().label`）+ 后端状态中转更稳。

## 19. e2e 假 embedding 自带「假相似」：阈值判定类用例被伪数据带偏

### 现象

新增的相似度 e2e（`e2e/11`）在**默认阈值 0.5** 下两栏就全命中（卡片角标如 `0.753`）；把阈值降到 0 之后，反而又拿不到结果。

### 根因

`MockEmbedder::pseudo` 的取值区间是 `[-0.5, 0)`（均值 -0.25，**非零均值**）→ 每个分量都偏负，
任意两条伪向量余弦 ≈ `E[v]² / (E[v]² + Var[v]) ≈ 0.75`，假实现自带一个「全都相似」的基线；
换成零均值噪声后又有另一半组合是**负**余弦，`score >= min_score`（阈值 0）照样过滤。

### 修复

改成**零均值噪声 + 0.1 的各向异性基线**：任意两条 ≈0.1（恒正、远低于默认阈值 0.5），
与真实 embedding 空间的各向异性一致 —— **阈值 0 → 全命中、默认 0.5 → 全过滤**；单测加断言锁住该性质。

### 后续参考 / 通用约束

- **测试替身光「确定性」不够，分布（均值 / 方差 / 相似度基线）同样决定用例结论**。
- 失败先读 `test-results/*/error-context.md` 的页面快照核对 UI 实际值（角标、输入框），再怀疑断言与数据。
- 阈值 / 排序类用例让基线相似度与阈值**分居两侧**（本例 0.1 vs 0.5），别让用例「刚好压线」。

## 20. e2e 相似度用例的两个交互坑：helper 不幂等 + 持久化偏好跨用例串味

### 现象与根因

1. 连续两次「跑相似度索引」时，第二次点设置齿轮被**自己的遮罩**拦下（`intercepts pointer events`）——`openSettings` 每次都点齿轮，但设置是**悬浮面板**，第一次调用后它一直开着。
2. 上一轮中断的用例把阈值 0 留在 localStorage，新用例一开就全命中 —— 阈值是**持久化偏好**，而同 worker 的 spec 共用同一 WebView2 profile（跨文件、跨轮次保留），中断的用例不会执行收尾清理。

### 修复

`openSettings` 幂等（面板已可见就复用）；用例起点用 `resetBothPanesAndRequery(modal)` 拉回确定默认，收尾用 `clearSimilarityThresholds(page)` 清偏好（与 `setListBlockSize` / `clearListBlockSize` 同一约定）。

### 后续参考 / 通用约束

- 悬浮面板类 helper 一律做成**幂等**（先可见再点开），否则「连续调用同一 helper」的用例必踩遮罩。
- 凡被用例改动的**持久化偏好**（localStorage）：起点显式重置或收尾清理 —— 跨文件共用 profile 时尤其重要。
- 相似度功能的完整经验见 [开发经验.md](./开发经验.md) 第 4 节；同类教训见 §5。

## 21. e2e 收尾「kill 即删」：用例全绿的一轮被 teardown 判失败（Windows 句柄释放时序）

### 现象与根因

`pnpm e2e` 29 个用例全部通过，收尾却报 `1 error was not a part of any test` + `[ELIFECYCLE] exit 1`：
Playwright 把该 worker 判失败，报错落在 `e2e-helpers.ts::disposeApp` 的 `fs.rmSync(app.dataDir)`。

- 这是**竞态**，不是某用例的逻辑问题：同一轮日志里 w0 / w3 的**最后一个实例**没有 `[app] 进程退出` 行，
  且 `temp/e2e-w0-2`、`temp/e2e-w3-2`（各含 preview 目录）**留在磁盘上**；w1（最后一个实例走
  `restartApp`，那里等了退出 + 2s）与 w2（恰好死在 rm 之前）没踩中。
- 根因在 `closeApp`：`taskkill /PID` → 固定 `sleep(1500)` → `taskkill /F /T` **发出即返回**，
  从不等待进程真正退出；紧接着 `disposeApp` 就删目录。Windows 上 kill 返回 ≠ 句柄已释放
  （`paim.db`、缩略图、asset 协议读过的文件），而 `fs.rmSync` 的 `force: true` 只忽略 ENOENT、
  **不重试锁占用** → EBUSY 直接抛 → 整个 worker 判失败（用例结论被环境噪声盖掉）。

### 修复

1. 新增 `waitForExit(child, ms)`（`exitCode` 已置位即返回；否则听 `exit` 事件，定时器 `unref` 不拖住退出）；
   `closeApp` 改为 `taskkill /PID` → 等 3s → 未退出再 `/F /T` → 等 10s → 仍未退出记 `[app] …` error；
2. `disposeApp`：关闭 → **等退出** → `removeDirBestEffort()`（`rmSync` 带 `maxRetries/retryDelay`，
   仍失败则改名为 `*-stale-<ts>` 让出目录名），**绝不抛**；
3. `globalSetup` 起跑前扫掉残留的 `temp/e2e-*` / `preview-e2e-*` / `*-stale-*` —— 因为「本 worker 内序号」
   每轮从 0 计数，上一轮泄漏的目录会被本轮同序号**复用旧库**（库里已有同 md5 的图 → 用例被判重复导入），
   这个隐性污染比直接报错更难查。

### 后续参考 / 通用约束

- **进程生命周期类 teardown 一律「等退出再动它的文件」**：kill/close 都是异步生效的，固定 sleep 是猜。
- **清理失败不得改变测试结论**：teardown 只记日志（改名让位 + 交由下轮 globalSetup 扫尾）。
- Windows 上目录内含被占文件**不能删、但能改名**——「改名让位」比无限重试更可靠。
- 同类教训：§6（vite 监听句柄挡住数据目录改名）、§8（e2e 全量偶发「页面消失」）。

## 22. 全屏查看按一次 → 跳两格：键盘导航两份实现（共用胶囊 + 局部监听）

### 现象与根因

在提示词详情用「从外界导入图像」把关联图像撑到 3 张以上后，双击进全屏查看按一次 → 索引从 1 / 3 直接到 3 / 3（跳项）。

- `NavAndIndex`（共用胶囊）**内置**键盘导航：`document` 监听 ←/→、Home/End，派发 first/prev/next/last（详情弹窗与查看器共用同一份，设计注释写明「不依赖焦点」）；
- `ImageFullscreenViewer` 又自己注册了一份 `window` 监听，直接调 `nav(±1)`；
- 一次按键两个监听都收到（事件冒泡依次经过 `document` 与 `window`），各走一次 → 索引 **+2**。
- 为什么长期没暴露：1 张图时箭头禁用；2 张图时 +2 被钳位到末项，看起来和正常翻页一样；Home/End 重复触发是幂等的——**≥3 张图才看得见**。
- 定位手法：先写用例把两个猜想分开证伪（`e2e/12`）——「双击第 N 张应以第 N 张开场」的用例通过、「按一次只走一格」的用例失败 → 直接指到键盘双监听，而不是 payload 索引算错。

### 修复

删掉 `ImageFullscreenViewer` 里的 `window` keydown（含 Home/End 分支），键盘导航统一由 `NavAndIndex` 负责（查看器模板已把它的四个事件接到本组件的 `nav`/`goFirst`/`goLast`）。

### 同源的另一面：胶囊是 document 级，不区分层级

顺着「谁还注册了导航键」全库排查后，**「同一视图内同键注册两次」只剩查看器这一处**（其余 keydown 是 Ctrl+F / F5 / Ctrl+P·I·T·A / Esc / Alt+I / 输入框内键，与 ←/→/Home/End 不重叠）。但胶囊的 `document` 监听是**挂载即生效**，于是暴露出第二类问题——**穿透**：详情弹窗上再叠一层（嵌套图像详情 / 图像导入选择器 / 相似结果页 / 确认框）时，被盖住的底层胶囊照旧响应 ←/→/Home/End。嵌套层的 order 恒为 1 条（`:order="[xxx[0]?.id ?? '']"`），所以**不会**出现「+2 跳项」，但底层条目会被悄悄切走（关掉嵌套层才发现在另一条上）；相似结果页则是被 `watch(current.id)` 收起——那其实是在兜底这个泄漏。

修复与两个详情弹窗既有的 Ctrl+F `guard` 同思路、一处收口：

- `NavAndIndex` 增可选 `disabled`：`onNavKeydown` 首行 `if (props.disabled) return;`（不 `preventDefault`，按键留给上层）；
- 两个详情弹窗把「上层叠加层是否打开」收敛成**一个 computed**（`overlayOpen`），既给 `guard`、也给 `:disabled="overlayOpen"`，避免两处条件各自漂移；
- 回归用例两条（`e2e/12`）：分别覆盖两个弹窗，断言「叠加层开着时按 ←/→，底层索引文案不变」；实现后临时停用守卫再跑一次，确认两条必红（否则用例无意义）。

> 另注：胶囊对 `INPUT/TEXTAREA/SELECT` 放行是既有设计（编辑/搜索时不导航），本轮未改。
>
> 后续修正：`overlayOpen` 原用「任一层打开」（`anyOpen`）当上层信号，笔记直接打开嵌套详情时**自己那层也算进去**，把自己的胶囊停了 → 方向键失效。改为按覆盖层 z 栈判断「是否存在高于自己的层」（`nested.hasLayerAbove(myZ)`）：主页详情传 `baseModal` 仍被上层槽停用，栈顶嵌套槽无上层则放行。`e2e/35` 用方向键翻页断言新增覆盖。

### 后续参考 / 通用约束

- **共用组件已内置的能力，调用方不要再实现一份**：`NavAndIndex` 的键盘导航是内置设计，调用方只接事件（图像详情 / 提示词详情就是这么用的，只有查看器多写了一份）。
- **document/window 级全局监听要显式处理层级**：挂载即生效、不区分谁在最上面；有叠加层的组件必须提供「停用」入口，并在每处叠加关系上接线（参考既有的 Ctrl+F `guard` 写法）。
- 这类问题随**列表长度**开关：写用例要凑到能触发的规模（本例 ≥3），否则「通过」是假的；跨用例共用实例时，**不要假设总数**（用「前后不变」比较，别写死 `/ 2`）。
- 排查时优先「两个猜想各写一条断言」，先让用例把 payload 侧与交互侧分开证伪，再动代码；修完再临时停用守卫跑一次，证明用例真的能红。

## 23. 特殊标签计数是内存值：改了标签关系却没重拉，「无标」chip 停在旧数字

### 现象与根因

提示词主页给一条「无标」提示词打上标签（批量工具栏、或把筛选区标签拖到卡片）后，左栏「无标」chip 的数字没变——该消失时也仍然在。图像主页同理。

- 特殊标签命中数（`收藏` / `无标` / `单语` / `未引` …）由后端聚合、主页拉到 `specialTagsCounts`（普通 `ref`）后**不会随卡片列表自动更新**；而它随「标签关系」变化：给无标条目打标签 → 无标 -1。
- 打标签的两条入口此前只刷了筛选区：`useBatchTagAdd` / `useCardTagAdd` 的选项名叫 `loadTagFilter`，成功后只调它（`getTagData` + `getTagsMap`，含普通标签计数与标签源），**没有**调 `loadSpecialTagsCounts`。标签管理保存（删除标签会让条目变「无标」）也只调了 `loadTagFilter`。

### 修复

- 两个主页各加 `reloadTagViews()`（`Promise.all([loadTagFilter(), loadSpecialTagsCounts()])`），注入 `useBatchTagAdd` / `useCardTagAdd`；两个组合式函数的选项随之改名 `reloadTagViews`，类型注释写明「筛选区 **和** 特殊命中数都要刷」——只刷一半正是本次问题的形状，选项名必须把契约说全。
- `onTagManagerSaved` 同样改走它。
- 回归用例 `e2e/13`（提示词主页批量、图像主页拖拽各一条）：断言「最后一条无标条目被打上标签后，无标 chip 消失」。chip 只在计数 > 0 时渲染，比读数字稳，而且同时证明了落库与主页刷新两件事。

### 顺带审计（同一类：改了数据没重拉计数）

- **已覆盖**（都经过 `loadPrompts` / `loadImages`，其中已含本计数）：详情关窗（有改动时）、上传完成、切页脏标记、批量收藏、批量删除、单张删除、回收站恢复 / 清空 / 彻底删除（彻底删除的条目本就 `is_deleted = 1`，不进计数）。
- **卡片上的单张收藏**（`useItemToggle.toggleOne`）原先只写回列表项，没重拉特殊计数 → 「收藏」chip 停在旧值。已补：`useItemToggle` 增 `afterToggle` 回调，两个主页传 `loadSpecialTagsCounts`（卡片上只有收藏这一项切换，所以只重拉该计数、不重拉整个筛选区）；`afterToggle` 自身失败单独吞掉，避免切换已成功却报「更新失败」。

### 后续参考 / 通用约束

- 「内存聚合值 + 多个写入口」是漏刷的温床：**凡改数据的地方都要问一句「哪些计数依赖它」**，并把刷新收成一个具名函数（`reloadTagViews`）供各入口复用，别让每个入口各自记得刷一半。
- 组合式函数的回调选项要按**契约**命名：`loadTagFilter` 这种名字会诱导调用方只传「筛选区刷新」，改名 `reloadTagViews` 后契约写进类型注释，接错一眼可见。
- 计数类断言优先用「chip 的出现 / 消失」（计数 > 0 才渲染），而不是读数字：既不受跨用例数据规模影响，也顺带证明主页确实刷新过。

## 24. 多层详情跳转的静默失效：入口被条件隐藏 + 嵌套层漏接线

### 现象与根因

图像详情 → 相似结果页 → 点提示词结果 → 打开的提示词详情是**嵌套态**（父级传了 `is-nested`），在它的**内容上右键没有任何菜单** —— 不是点了没反应，而是**根本没有菜单项可选**。

两处叠加：

- 内容右键的菜单项写着 `v-if="similarityEnabled && !isNested"`：嵌套态下**一个子项都不渲染**，`ContextMenu` 弹出的是**空盒子**（CSS 上就是一块空白浮层，看起来与「右键没绑定」一模一样）；
- 同一层嵌套还**缺 `@open-*` 接线**：`ImageDetailModal` 里那处嵌套 `PromptDetailModal` 只接了 `@close`/`@updated`，`PromptDetailModal` 里那处嵌套 `ImageDetailModal` 只接了 `@close`/`@replaced`/`@safe-synced`。**所以就算把菜单放开**：点同类结果 → **静默无反应**（emit 无人接）；点跨类结果 → **再叠一层**（无上限）。

### 为什么难发现

- 症状是「没有反应」而不是报错：空 `ContextMenu` 与「没绑右键」在界面上无法区分，只能靠读条件表达式定位。
- **层数护栏做在了入口上**（`!isNested`）→ 功能不是被限制，而是被**隐藏**；后来想放开时还得先发现嵌套层缺接线，否则放开的只是入口、链路仍是断的。
- 要 3 层才看得出危害：2 层时一切正常（首轮实现只覆盖到 2 层，所以看起来是好的）；「越点越多」也只有连点几次才暴露。

### 修法与验证

修法是把护栏从入口挪到**跳转目标**上（嵌套详情的「槽位模型」）—— 模型、规则与接线清单见 [开发经验.md](./开发经验.md) 第 5 节。
回归用例 `e2e/11` 第 3 条（嵌套层内容右键可见 → 跨类结果落本层槽 → 同类只替换 → 逐层关闭后底部原样），**修复前必红**（右键后等不到菜单项）。
（后续已重构成显式「嵌套详情栈」：`useNestedDetails` + `<NestedDetailSlots>`，`isNested` 上抛分支与接线不再散在两个弹窗里。）

### 后续参考 / 通用约束

- **共享能力（结果跳转 / 快捷键 / 右键菜单）要在每一层各接线一次**，漏一层的表现往往是静默无效（与 §22 同源）。
- **别用「条件隐藏入口」当护栏**：它会把 bug 伪装成「没这功能」。限制要做在**跳转目标**上；「置灰 + `title`」只能当临时手段，且一旦按槽位模型放开（本轮把「禁止二级跳转」的置灰去掉，见 `e2e/14`）就要连 title 一起收拾干净。
- 这类交互**先用 e2e 钉住再改**：断言写成「层数 + 逐层关闭后关键内容仍在」，不要猜 DOM 顺序。

## 25. 换槽后嵌套详情「停在旧 id」：大图变「无图像」，同类结果又叠一层

### 现象与根因

相似度结果里**多次跳转**后，嵌套的图像详情界面变空（大图位置显示「无图像」）。同一轮还夹着第二个症状：在嵌套图像详情里点提示词结果，会**再多叠一层**（嵌套提示词出现两个）。

- 第一处：详情按「进入那一刻的顺序快照」定位当前项（`useDetailSnapshot.init()` 只在初始化时把 `currentId` 固定住）。而**换槽只是改 props**（`images` / `order` 换成新内容），嵌套槽没有 `v-if` / `key` → 实例不重建 → `currentId` 仍是旧 id → `current` 变 `null` → `origSrc` 被清空 → 模板落到 `<p>无图像</p>`。用户看到「跳几次后空了」，真实状态其实是**实例没换、数据换了**。
- 第二处：在**嵌套**图像详情里点提示词结果时，被接住的是它**自己的** `@open-prompt`（结果页挂在它自己身上）→ 它在内部再开一层提示词 → 链变 4 层，且嵌套提示词有两个（违反「各自的嵌套层最多一个」）。

### 为什么难发现

- 与操作路径强相关：单次跳转一切正常，要「多次跳转」才复现。
- 首版 e2e 只断言**层数**（`toHaveCount`）——层数是对的、内容是空的，于是用例绿而界面空（典型的「断言选错了信号」）。
- 「数据换了」在 Vue 里是隐性的：props 变了但组件不重建，依赖 `watch(open / initialIndex)` 的初始化逻辑不会重跑。

### 修法与验证

- 两个嵌套槽加 `:key`（跟槽内容 id 走）→ 替换时重建实例，`init()` 重新定位，旧实例的本地状态一并清掉；
- **嵌套实例**的跨类结果改为**上抛**（`ImageDetailModal.onOpenSimilarPrompt` 在 `props.isNested` 时 `emit("open-prompt")`），由宿主替换它那一层 —— 规则见 [开发经验.md](./开发经验.md) 第 5 节；
- 回归用例 `e2e/11` 第 3 条加严：换槽后断言**大图真的换了**（无「无图像」且 `src` 变成另一张）与**提示词槽内容换新**，修复前两处都红。
- （后续重构成「嵌套详情栈」：`:key`、上抛与实例重建都收敛进 `NestedDetailSlots` / `useNestedDetails`，弹窗侧只剩「调 `openNested(kind, id)`」，此类漏改不再可能发生。）

### 后续参考 / 通用约束

- **「改 props」不等于「换实例」**：靠「打开那一刻」初始化的状态（详情快照、缓存、本地草稿）必须随内容变化重建（`:key`），否则界面停在旧 id / 旧内容上。
- 断言「槽位替换」不要只看层数：**层数对 ≠ 内容对**，要断言内容真的换新（本例：`src` 变化、旧文案消失）。
- 结果页曾挂在每个详情实例上 → 详情侧必须自己决定「用本层槽还是上抛」，这是槽位模型最容易漏的一条；现已**上提为页面级单例**（挂在详情内部会被宿主的 `:key` 重建连带销毁，详见 [开发经验.md](./开发经验.md) 第 5 节）。

## 26. 三级链路第三跳「按钮可用却点了没反应」：目标已在槽里，但没被抬到最上

### 现象与根因

图像详情 → 提示词详情 → 图像详情（反向亦然：提示词 → 图像 → 提示词）走到第三层后，再点「编辑提示词」/「查看图像详情」：
按钮**没有置灰**，点了却**没有任何反应**。（阶段：二级跳转刚放开、护栏从入口拿掉之后。）

- 第三跳的目标**常常已经在另一类槽里**：第三层是上一层内容的跨类详情，很容易指回上一层已展示的那条；
- `openNested` 那时只是**重新赋值同一个 id**：槽的 `:key` 跟内容 id 走 → key 不变 → **不重建**；
- 而两个槽都固定 `z-50`，靠挂载顺序定上下（后挂载的在上）→ 赋值不改顺序 → 目标槽仍被上方的槽压着；
- 于是「槽里确实有它」在视觉与交互上都等于「什么都没发生」——「已在槽里」这个分支被当成了 no-op，
  而用户的意图是「把那个详情拿上来」。

### 修法与验证

- `openNested` 增「已在槽里」分支：**只置顶、不重复拉取**（重复赋值会白换 props，还可能触发宿主详情的数据重拉）；
- 用一个**覆盖层 z 栈**（`zStack: string[]`）承载层级：每次打开（含「已在槽里」、含替换槽内容）把该层 token **追加到栈尾**（已在栈内则先移除再追加 = 抬到最上），各层遮罩层级由 `z = 50 + 栈内位置 + 1` 算出，暴露 `imageZ` / `promptZ` / `similarZ`，由 `<NestedDetailSlots>` 与页面传给对应弹窗；关闭时把 token 出栈，其余层紧凑重排。
  曾用「栈里加 `front` + 两档固定 z（50 在下 / 51 在上）」，但固定档位表达不了「结果页压在发起它的详情之上、点结果开的详情又压在结果页之上」，故改为按打开顺序编号；
- 层级最低仍从 50 起：必须低于 `InlineDialog` 的 `z-[60]` 与右键菜单 `z-[70]`，否则弹窗自己的子对话框会被自己的遮罩压住；栈深有界（≤4），远达不到 60；
- 回归用例 `e2e/14` 后两条（三级链路两个方向）：断言「目标槽能直接点到关闭钮」——被压住时遮罩会拦住点击
  （Playwright 报 `intercepts pointer events`），**修复前必红**；相似结果页也接进同一套层栈（页面级单例、必须显式关闭），
  关闭顺序必须**自顶向下**（先关结果页之上点开的详情，再关结果页），否则 ✕ 会被上层详情拦下，用例见 `e2e/11`。设计口径见 [开发经验.md](./开发经验.md) 第 5 节。

### 后续参考 / 通用约束

- **「已在某处打开」不是 no-op**：用户动作的意图是「看到它」；实现要么置顶、要么聚焦，静默返回就是 bug
  （浏览器 / 窗口管理器的既有语义：点到已开的窗口 = 把它提到最前）。
- 同类弹窗多实例叠放时 **DOM 顺序即层级**，而换内容 / 重建实例都会改挂载顺序 → 层级必须**显式**（z 或重新挂载），
  不能依赖「谁后挂载」。
- 层级跟**打开顺序**走，别用固定档位：把各层 token 按打开顺序入一个栈、`z = 基准 + 栈内位置 + 1`，关闭出栈后紧凑重排。
  固定档位只够表达「A 恒压 B」，一旦需要「结果页在发起它的详情之上、它点开的详情又在结果页之上」就不够用。
- 叠放层级要给**子对话框**留余量（本项目叠放层从 50 起、仅几层 → `InlineDialog` 60 → 右键菜单 70）；越权的 z 会把弹窗自己的弹窗压住。
- 同类教训：§24（护栏做在入口上 → 功能被隐藏）、§25（换槽不换实例 → 内容停在旧 id）。

## 27. 「两张图只关联上一张」：e2e mock 图同毫秒写出相同内容，被应用 MD5 去重

### 现象与根因

全量跑时 `e2e/01`「两张图像附带同一提示词，应只创建一个提示词并关联两张图像」偶发失败：
`两张图像都应关联到该提示词` 期望 2、收到 1；单跑往往又能过（载荷一变，两次 `writePng` 就跨过了毫秒边界）。

- `writePng` 用 `Date.now() % 0xffffff` 当像素种子 —— 精度只到毫秒，**同一毫秒内的两次调用写出完全相同的字节**；
- 应用（行为正确，非 bug）按 MD5 去重：`image_service::import_with` 命中 `find_by_md5` 即复用已存在记录并返回
  `is_duplicate = true`（不落新文件、不插新行）；
- 于是 `paths: [p1, p2]` 这一批只剩**一条**记录，第二张图的「关联提示词」无处可落 →
  断言表现成「少一张」，而不是一眼能看出根因的报错（`import_images` 把关联失败放进 `errors` 返回，
  用例当时没有检查它）；
- 量化：把同一段播种逻辑在紧循环里跑 2000 次，旧播种**连续两次内容相同 1917 次**（≈96%），新播种 0 次；
  真实用例里两次写入之间还有 `deflateSync` / `mkdirSync` / `writeFileSync` 的开销，命中率低得多但**非零**
  —— 这正是它表现为「偶发」而不是「必现」的原因。

`paim.log` 的迷惑点：`[PagedBlocks:image] total 更新 0 → 2` 看着像「两张都入库了」，其实是**同一实例**里
上一个用例（`01` 第 1 条）留下的那张 + 本批的 1 张（两用例共用同一实例，日志前缀同为 `[E2E w0-0]`）。

### 修法与验证

- `writePng` 种子改为「**自增序号 + 时间 + 随机**」三重混合 → 同进程内每次写入内容必不同；
- 加兜底自检：连续两次写出相同内容**直接抛错**（把「少一张」这种难查的断言失败换成指名道姓的根因）；
- `e2e/01` 该用例增断言：`import_images` 的 `errors` 为空、`results` 为两条**不同** id、两条都非 `is_duplicate`
  —— 一旦发生去重，报错会直接点出「内容重复」，不必再从关联数反推；
- 回归：`pnpm e2e 01-upload 03-replace 12-navigate 14-second` → **12 passed**（`03` 的两个替换分支依赖
  「覆写后 md5 必不同」，同样受益）。

### 后续参考 / 通用约束

- **造数 helper 的「随机」要真随机**：只依赖毫秒时间戳，等于把「两次调用是否同值」交给机器速度 —— 快机器上必现。
  要唯一就用**序号/计数**这类与时间无关的单调量（或 `randomUUID`），时间/随机只当补充。
- **被测系统有去重 / 幂等语义时，造数与断言要与之一致**：多份数据要保证「不同源」，单份数据要保证「同源」
  （`e2e/03` 的 SameImage 分支刻意**不**覆写 mock 文件，走的就是「同 md5」）。
- **失败信息要指向根因**：只断言「数量少了」几乎无法反推是去重；主动断言「无错误 + 记录数 + 非重复标记」，
  下一次失败才能自解释。

## 28. 「提示词保存卡住、release 又没有日志」：单连接锁 + 主线程同步命令 + 两套日志口径

### 现象

未启动 llama.cpp 时，在提示词详情里改内容点保存会卡住（事后无法复现）；release 构建下 `paim.log` 没有任何相关输出，连失败都没记录。

### 根因

- 保存路径**完全不碰 embedding 服务**：`update_prompt_detail` → `prompt_service::update_detail` 只写 `prompts` 表，唯一的 llama 关联是内容变更时把该行 `vec` 置 NULL 作失效标记（命令层 `make_embedder` 只有相似度那 5 处调用点）。所以「llama.cpp 未开启」不是原因，而是**背景**——那段时间后台更容易有长任务在跑。
- 真正冻住窗口的是这条链：不带 `async` 的 `#[tauri::command]`（宏里是 `ExecutionContext::Blocking`）**在宿主主线程内联执行**；IPC 走自定义协议（`ipc-protocol.js` 用 `fetch(convertFileSrc(cmd, 'ipc'))`），而 wry 的 `WebResourceRequested` 回调在 UI 线程**内联**调用 handler（`wry-0.55.1/src/webview2/mod.rs` 的 `custom_protocol_handler(...)`，deferral 只延后响应）。命令体里的 `db.0.lock()` 是**无超时**等待，一旦别的线程持锁，消息循环停摆——与第 12 节同一条链，只是这次受害者是「保存」。
- llama.cpp 不常驻会放大另一面：一次失败请求的成本被三处叠加——本机被拒连接本身就要 ~2s（实测 8080 / 8099 / 12345 / `::1:8080` 全在 2050ms 上下）、`post_json` 重试 1 次 + 固定 500ms 退避、ureq 总超时 180s。于是「服务没起」的索引任务按每条 ≈4.6s（文本）/≈6.7s（图像）空转：525 条约 20 分钟，万级数小时，期间 `indexing` 一直为真、没有取消入口。
- release 没日志是三因叠加：① 默认级别就是 `warn`；② 索引/缩略图失败用的是 `log::warn!`，而唯一注册的 logger（`tauri_plugin_log`）只在 `cfg(debug_assertions)` 下注册 → release 里这些记录被直接丢弃；③ 保存路径一个埋点都没有，所以即便把级别开到 debug 也看不到东西。附带第四条：release 的 `paim.log` 在**进程工作目录**，不可写时静默失败。

### 为什么难发现

- **现象不可复现**：能长时间持锁的多是**一次性自愈型**任务，最典型是缩略图懒自愈——可见窗口变化触发、在锁内整批解码+编码、补完就不再发生。
- **卡死期间日志是断流的**：日志写入本身也走主线程命令，主线程被占住时排不上队（不是没打，是打不出来），恢复后才集中补写，时间戳与真实发生时刻对不上。
- 最关键的失败信号恰好落在唯一没有 sink 的通道上（`log::*` 在 release 无 logger），排查者看到的只是一个空文件，很容易怀疑「日志系统坏了」。

### 修法与验证

- 观测性：`infra/db.rs` 的 `DbConn::lock` 计量等待/持锁，超 500ms 记 WARN 并带调用点 `文件:行`；等待时**立刻**打出「当前持锁者 + 已持多久」，卡住期间就有证据。`commands::timed` 给两个详情保存做成对埋点（`update_prompt_detail` / `update_image_detail`），前端 `saveFields` 同步成对埋点（>500ms WARN），缩略图自愈 >2s 记 WARN，`log::*` 全部换成 `crate::log_*!`。
- 降级：embedding 客户端超时收紧（连接 1s / 读 45s / 总 60s）、退避 500ms→200ms、连续失败开 30s 冷却断路器；索引开跑前 `probe` 预检（失败**不清空**已有向量）、连续 5 条失败即中止、新增 `cancel_image_index` / `cancel_prompt_index`、进度事件按 1/200 降频且带中止原因；检索在源无向量时先看断路器，立刻给可读错误（设计取舍见 `docs/开发经验.md` 第 6 节）。
- 验证：`cargo check` + 新增 `src-tauri/src/infra/embedding_client.test.rs`（断路器状态机、响应解析形状、归一化）。
- **架构层收口（P2，同轮完成）**：把「命令形态」变成唯一约定——访问数据库一律 `async fn` + `infra::db::blocking`（从 `commands::db_blocking` 搬到 infra，infra 自身的命令也能用），纯文件 IO / 编解码 / 系统调用一律 `infra::task::spawn_blocking`，只有微秒级命令保持同步；长任务统统改成「短锁取数据 → 无锁做重活 → 短锁回写」：缩略图自愈/重建（`thumbnail_service::targets_by_ids|all_targets|build_missing|write_paths`）、图像导入/替换（`prepare_source|dedupe_by_md5|prepare_files|insert_prepared`，`replace_ensure_old|replace_commit`）、检索打分（`image_rank_candidates|prompt_rank_candidates|score_ranked`）、`log_msg`/偏好导入导出/字体映射等文件 IO 命令。命令形态与拆分约定写进 `项目架构.md` 的「命令形态」一节，设计取舍见 `docs/开发经验.md` 第 7 节。
- 下次复现口径：`PAIM_LOG=debug`（或安装目录 `release-log-level = "debug"`）→ 触发缩略图自愈（换新数据目录或删缩略图）→ 点保存 → 现场读 `paim.log`，出现 `[SelfHeal] 校验慢` / `db 锁等待中 … 当前持有 …` / `db 锁持有 …` 任一行即点名元凶；`update_prompt_detail 开始` 没有配对的「完成」即卡在该命令内。

### 后续参考 / 通用约束

- **单连接 + 长阻塞放错位置 + 主线程同步命令 = 谁来都冻**：单连接是既定结构（换来的是简单与一致），能消除的是后两项——**所有**可能超过几十毫秒的命令都下阻塞池（本轮已全量迁移；`#[tauri::command(async)]` 不算迁移，见第 12 节的修正），且**绝不把长阻塞放进持锁闭包**：`open_image_location` 曾把 Shell 调用（`SHOpenFolderAndSelectItems`）写在锁内，一次卡住就占死全局锁，把保存等所有 DB 命令一起连坐。
- **锁等待区分来源**：默认**有界**——等待超过 `LOCK_TIMEOUT`（10s）即报错退出，日志与错误文案都点名当前持锁者（卡死 → 可读的失败 + 证据）；只有备份导入/导出这类设计上整段独占的长任务走 `DbConn::lock_unbounded()`（等待无上限）。因此语义上必须排队的等待只会「变慢或报错」，不会再无声冻结。
- **`#[tauri::command(async)]` 是个陷阱**：宏对同步函数体生成的代码是「放进 async 任务」，占的是 async 工作线程（默认按核数），几条慢命令就能拖住整个异步运行时；真正该用的只有 `spawn_blocking`（独立阻塞池）。
- **失败必须快且可读**：接入任何可选外部依赖（模型服务、代理、外部 CLI）时，超时预算、重试与冷却要在传输层统一钉死；「跑满全表才发现服务没起」是设计缺陷，不是用户操作问题。
- **日志通道只能有一套**：`log::*` 与项目自有 `log_*!` 并存，必然出现「某条通道在某个构建下没有 sink」；release 排查前先确认级别与文件位置（见 `docs/日志使用说明.md`）。
- **不可复现的卡顿先加锁计量**：`try_lock` 失败即打「等待中 + 当前持锁者」，比事后统计持锁时长有效得多。

## 29. 「设置页报的向量维度与实际不符」：embedding 服务自报的 `meta.n_embd` 不可信，维度必须实测

### 现象

设置页相似度「测试」连接显示维度 512，但库里实际索引出的向量是 768 维；更隐蔽的是，维度不一致护栏拿这个错误基准去比对，增量索引该终止时不终止（或该放行时误判），提示词保存等功能的提示也据此失真。

### 根因

- llama.cpp 的 `/v1/models` 返回 `meta.n_embd`，那是**模型文件自报**的声明值；服务在 `--pooling last` 下对单条请求返回的是**池化后的向量**，其长度与声明值不是一回事。
- 本机实测（`embeddinggemma-2-Q8_0.gguf`）：`meta.n_embd = 512`，而真实文本向量 = 768、真实图像向量 = 768（两张不同 PNG 实测同为 768）。即 ① 图/文同维；② 声明值不可作为维度基准；③ 设置页原本显示的 512 是错的。
- 之前 `EmbeddingServiceInfo.dim` 直接从 `meta.n_embd` 取，于是「实测」与「声明」的错位被带进了所有用 dim 的地方（设置页展示、探测预检、检索维度过滤）。

### 为什么难发现

- 声明值摆在权威位置（服务元数据接口 / 模型文件头），天然让人以为可信，不会去怀疑它与真实输出不符。
- 只有在**真跑一次请求数长度**时才会暴露差异；平时接口调用成功、返回 200，看不出问题。
- 图与文同维（都是 768）说明这不是「多模态投影后维度变了」的常见解释，更不符合直觉。

### 修法与验证

- `Embedder::info()` 的 `dim` 改为**实测**：真跑一次固定短文本（`PROBE_TEXT`）数出返回向量的长度，不再读 `meta.n_embd`。
- 图像侧维度探测同理：不是声明、不是猜，而是真跑一张 32×32 的纯色探测图过视觉塔，量返回长度（尺寸取 32 是实测 1×1 起视觉塔就接受，留余量防换模型后对过小图挑食）。
- 探测服务时不再只看 `meta.n_embd`，改为在 `scripts/probe-embed.mjs` 里打印「声明维度 vs 实测长度」对照，一眼看出不符。
- 验证：`pnpm check` 全绿；`cargo test` 含新增 `mock_info_reports_measured_dim_and_injectable_vision`（`info().dim == mock.embed_text(...).len()`）；探针脚本打印 `n_embd=512 实测=768`。

### 后续参考 / 通用约束

- **外部服务自报的元数据只能当线索，不能当基准**：凡是构成**数值契约**的元信息（向量维度、单位、编码方式），一律以「实际调用一次并测量结果」为准。与 embedding 模型「不依赖 `meta.n_embd`、必须实测」「不轻信 `/v1/embeddings` 的形状声明」是同一条原则。
- 探测的代价要压到最小：文本侧复用 `info()` 里已经跑过的那一次，图像侧只跑一张几十像素的图——预检不能变成第二个长任务。
- 失败的探测要有明确的兜底语义：探测本身失败（服务不可达）走可读错误；探测到的维度与基准不符则**一条都不进入计算**，不是跑完再用逐条比对兜底（见 `docs/开发经验.md` 第 4 节「维度不一致分四段处置」）。
- 配套：做法与设计取舍见 `docs/开发经验.md` 第 4 节；相关排查另见第 6 节（可选外部服务的降级）。

---

## 30. 「全屏查看跳到末尾，文件名变成 `—`」：跨窗口载荷只带"已加载的块"，未加载项没人按 id 回填名称

从图像详情进入全屏查看，导航到很靠后的条目（大库下顺序快照有 700+ 项）时，左上角文件名显示占位符 `—`；图片本身正常显示。

根因是两处口径对不上：

- 查看器载荷 `items[].name` 由主窗口一次性填好，取值来源是**详情弹窗已加载的卡片**（`ImagePage.detailImages` 只含已加载块，未加载块是占位骨架），而 `detailOrder` 是**全量 id 快照** —— 未加载过的条目 `name` 只能是 `null`；
- 查看器那侧的惰性补全（`FullscreenWindow.resolveMeta`）**只补标签、不补名称**，于是 `currentName` 的两条来源同时为空，模板 `{{ currentName || "—" }}` 落到占位分支。

为什么难发现：

- 只有「顺序快照远大于已加载量」时才命中——小数据量（几十张，一个块装得下）里每一项都加载过，永远看不见；必须 700+ 项**并且主动跳到未加载的那一段**才暴露；
- 图片照常显示会让人误以为"数据都拿到了"：`src` 是按 id 惰性取的（所以未加载项也能出图），名称却来自载荷 —— 同一个对象上两种字段来源不同，症状只落在其中一个。

修法与验证：

- `FullscreenWindow.resolveMeta` 改为同时返回 `name`（`commands.imageCardsByIds([id])[0]?.file_name`，与 `getItemTags` 并行取），沿用既有「查看当前项时按 id 惰性补全」这条通路，不新增 IPC 通道；
- e2e 12 号新增用例：把 `localStorage.paim.blockSize` 压到 2（主页只加载最早 2 张）→ 造 4 张图 → 查看器跳到第 4 张（落在未加载块）→ 断言文件名可见且 `—` 不可见（修复前必红）。

后续参考/通用约束：

- **跨窗口 / 跨页载荷里凡取自「当前已加载集合」的字段，都必须配一条按 id 惰性回填的通路**；载荷只带「渲染这一屏所需的最低限度」数据，其余按 id 补。
- 分块加载与懒补全的整体设计见 [缓存及加载优化设计.md](../缓存及加载优化设计.md)。

---

## 31. 「保存后界面卡死」：信号订阅者反向播报同一信号 → 自持循环（dev 报 `Maximum recursive updates`、release 直接冻结）

从图像详情进「编辑提示词」（嵌套提示词详情）改一个字符后保存：dev 下界面**正常**，但日志出现 `Maximum recursive updates exceeded in component <ImageDetailModal>`；release 下同一操作**直接卡死**，之后日志也不再产生（`%LOCALAPPDATA%\paim\paim.log` 里只剩卡死前那几行）。

根因是一个**自持循环**，触发一次就永久自转，不需要任何后续操作：

- `revision` 是「槽里内容变了」的广播，由 `NestedDetailSlots` 在内容真变时播报（`reportChanged()` → `revision++`）；
- **宿主详情与嵌套详情都订阅** `revision` 做各自的同步；
- 嵌套提示词详情的订阅回调里除了重拉自己的数据，还调了 `notifyUpdated()` → `emit("updated")` → 槽位再次 `reportChanged()` → `revision++` → 自己的 watcher 再触发……
- 实测（临时埋点，计数未设上限时约 **2 秒 3 万次**迭代）：`revision-watch → onDetailUpdate → replaceItem` 严格 1:1:1 陪跑，`prompt.notifyUpdated → reportChanged` 每轮把环闭合一次；每轮还捎带一次 `reloadRelatedPrompts()`（IPC）并标主页过期。

为什么难发现 / 两个环境的差异：

- Vue 的递归更新守卫（`Maximum recursive updates exceeded`）**只在 dev 构建编译进去**：dev 把循环中止掉、只留一条错误；release 没有守卫 → 循环无限跑 → 主线程被 render job 占满 → 界面冻结、日志停写。**同一份代码，dev 看起来正常只是被守卫挡了**；
- 埋点成对日志（`[PromptDetail] 保存开始` / `保存完成`）显示写库只用 **12 ms** —— 卡的不是数据库、也不是锁；只看「保存慢 / 锁等待」会一路查错方向。

最终修法与验证（方案 B：**无载荷信号 + 页面置脏重拉**）：

- 判据：`revision` 的**订阅回调只做本地重拉**，绝不在回调里向上播报（宿主与嵌套实例都如此）；"上抛"只发生在**内容真变的那一处**（保存 / 标签 / 换图 / 收藏安全）。
- 上抛改为**无载荷**：`emit("update")` / `emit("updated")` 不再携带实体；页面收到后只 `detailDirty = true`（关闭详情 / 重新激活时重拉），不再 `replaceItem` 传对象 —— 实体对象不再在「详情 → 列表」之间往返，环从**类别上**消失，而不是靠"接收方不得回投"这条约定守住。
- 走过的两条弯路（记下来避免重走）：① 只删一侧的 `notifyUpdated()` —— 能断环，但两侧不对称、且把宿主侧的主页同步一并削掉了；② 加"是否嵌套"的身份 prop 让嵌套实例不响应 revision —— 把「谁通知谁」编码成**身份判定**，仍要靠"新增宿主记得不传"这条约定。
- `e2e/14` 两条回归用例：嵌套提示词详情内改一个字符保存、嵌套图像详情内点收藏 —— 都断言操作完成 + 详情可逐层关闭（修复前在生产/调试构建下必超时）。
- 这次改动的副产物（浅响应列表必须显式通知依赖者）见第 32 节。

后续参考 / 通用约束：

- **信号型状态（`revision` 这类广播）的订阅者不得反向播报同一信号**：要上报变化就只在变化发生处上报，订阅回调里只做本地同步。与第 22 节（document 级监听不区分层级）同属「隐式双向耦合必须显式约束」。
- **dev 的告警不可当作"没问题"**：`Maximum recursive updates` 这类递归守卫告警是 dev-only 能力；凡是「dev 正常、release 卡死」的问题，先怀疑自激循环，再怀疑锁与 I/O。
- 配套做法（订阅式同步的设计取舍）见 [开发经验.md](./开发经验.md) 第 5 节的槽位模型。

---

## 32. 「弹窗内点收藏 / 安全，界面毫无反应」（要重开详情才更新）：浅响应列表依赖了父级的"顺手重渲染"

把详情的内容变化改成**无载荷信号**（第 31 节的方案 B）后，`e2e/08` 三条「弹窗内 UI **立即**翻转」立刻变红：点收藏/安全后，弹窗里的 title/label 不翻转（而后端写库是成功的 —— 日志里 `update_image_detail` / `update_prompt_detail` 都「完成」、无 `[ERROR]`）。

根因：

- `usePagedBlocks` 的列表是**浅响应**（`const items = shallowRef<Array<T | Placeholder>>([])`），详情在弹窗内是**就地改某条对象自己的字段**（`item.is_favorite = true`）——浅响应**不感知**，不会重渲染；
- 此前弹窗内能立即翻转，靠的是页面收到详情事件后 `replaceItem(id, item)`（浅 ref 重新赋值）**顺带**触发了依赖者重渲染；事件改成无载荷、页面只置脏之后，这条顺带链路没了；
- 失败分布本身就是证据：三条红里「图像详情切换安全」仍绿 —— 因为 `toggleSafe()` 之后还会 `await reloadRelatedPrompts()` 写 ref，顺带重渲染；只改字段、后面没有别的写 ref 的路径全红。
- 这条约束在本仓早就被 08 号用例头注释记录过（2026-09-12 回归：「详情把重载延后到关闭 + `updated` 不带数据 → 点了收藏/安全界面毫无反应」），说明它是明确要保住的既有行为，**不应改断言迁就**。

修法与验证：

- `usePagedBlocks` 新增 **`touch()`**：`items.value = items.value.slice()` —— 只换数组引用、不换内容、不换对象（与 `replaceItem` 同一手法）；两个页面的 `onDetailChanged()` 调它；
- 这样既保住第 31 节的「详情不跨层传实体」，又恢复弹窗内即时反馈：`e2e/08` 4 条 + `e2e/14` 6 条 + 11 / 13 / 18 共 **26 条全绿**。

后续参考 / 通用约束：

- **浅响应容器的持有者必须提供「内容就地变更后通知依赖者」的显式手段**（`touch` 这类"换引用不换内容"），不要指望上游顺手重渲染来兜底；子组件就地改父级数据的字段时，这条尤其容易失效。
- 反过来也提醒：**"界面能更新"这件事不该依赖与本功能无关的旁路**（这里靠 `replaceItem` 顺带刷新）——一旦那条旁路被正当移除，症状会以"看起来无关的用例变红"的方式出现。

## 33. 对侧详情停在旧快照：跨切片缓存只在「关联关系变化」时失效

### 现象

- 提示词详情的「关联图像」区：图像**删除前**打开过 → 删除后重开仍显示幽灵图；**删除期间**打开过（写进的是空列表）→ 恢复后重开仍是空；给图像加了标签后重开提示词详情，标签也看不到。
- 图像详情的「关联提示词」区同构：提示词软删 / 恢复后文案不进出；提示词改了内容保存后，重开图像详情仍是旧文案。
- 共同特征：**必须关掉详情、绕一圈再重开**才看得出问题，主页列表本身看着是新鲜的。

### 根因

- 两侧详情各持有一份「对侧快照」缓存（`relatedImagesCache` 键为 prompt id、`relatedPromptsCache` 键为 image id）。原本只在**关联 / 解除关联**这条路径上失效 —— 那时候能拿到对侧 id，做单条 `invalidate(id)` 就够。
- 但后端是**按 `is_deleted` 过滤之后**才返回关联结果的：删除 / 恢复 / 彻底删除 / 清空回收站都会改变结果，而它们不碰关联表；同理，标签、文件名、内容等字段变化也不碰关联表。两类变化都没有人通知缓存。
- 缓存的键是**对侧实体 id**，受影响的对侧条目无法从本侧精确枚举 → 单条失效做不到，只能整池 `clear()`。

### 为什么难发现

- 命中路径是「先开详情写快照 → 关掉 → 在别处改 → 再开详情」，中间隔着页面跳转与列表重载（主页重拉显得"什么都刷新了"），很容易误判成已同步。
- 这不是一条通路：**删除态挂在删除 / 恢复等 UI 钩子上、改实体挂在详情的内容变化事件上**。修完前者，后者照样漏，症状还会换个字段再出现。

### 修法与验证

- 两类变化都**整池 clear 对侧缓存**，并统一收口到 `src/views/detailEntityInvalidation.ts`：两个页面各只经一个本地入口调用它，删除态与改实体共用同一处，未来新增入口只要想到这一个地方（失败侧的通用写法见 开发经验.md 第 8 节）。
- 落点为什么在 views 层：`components / composables / utils` 属 web-shared、按分层规则不得依赖业务切片，而这两份缓存分属 image / prompt 两个切片 —— 只有视图层能同时引用（见 项目架构.md 分层表）。
- `e2e/17` 五条用例钉住：删除→恢复、删除前开过、对称侧（提示词）、图像加标签、提示词改内容。

### 后续参考 / 通用约束

- **缓存键是「对侧实体」的缓存，其失效点不止「关系变化」**：只要对侧实体自身的变化会出现在本侧展示里（删除态、标签、文案字段），变化点就必须作废它。
- 跨切片的共享失效逻辑**不要各自写在页面里**，收口到视图层单模块，避免"改一处漏另一处"。
- 写这类 e2e 时必须先「写旧快照」（先开一次详情）再制造变化，否则命不中缓存、修复前后都是绿的。
- 打标签有三条独立入口：详情内编辑、批量工具栏、拖拽打标。后两者只刷筛选区、不碰详情缓存，新增入口时要走 `useBatchTagAdd` / `useCardTagAdd` 的 `afterChange` 注入（由页面注入 `invalidateRelatedImagesCache` / `invalidateRelatedPromptsCache`），而不是在页面里另外记得调一次。
- 入口清单不止详情与标签：替换图像、标签管理改名 / 删除、上传、新建提示词选图、合并提示词、安全联动都会改变对侧显示，各自接在页面级入口（`onDetailReplaced` / `onTagManagerSaved` / `onUploadDone` / `onModalUploaded` / `onPromptsMerged` / `toggleSafe`）。
- 两层同步要分开想：**详情快照**（`related*Cache`，`e2e/17`）与**主页卡片投影**（`markPageStale` + KeepAlive 激活重载，`e2e/24`）。新增写入口时两层都要检查，别只修详情。

## 34. e2e 按角色取图像，撞上同为 `role="img"` 的索引状态图标

### 现象

把详情里的图像定位从 CSS（`locator("img")`）改成按角色定位（`getByRole("img")`）后，一批用例集体变红，且症状分两种：

- 点击类：`strict mode violation: getByRole('dialog', { name: '图像详情' }).getByRole('img') resolved to 2 elements`；
- 计数类：`toHaveCount(3)` 收到 4 —— **不报错、只差 1**，更隐蔽（11 条红里多数是这种）。

### 根因

- `VecStatusIcon`（详情操作栏的向量状态徽标）是 `<span role="img" aria-label="已建立相似度向量">`，与内容图（`<img alt=文件名>`）**共用 `img` 角色**；
- 因此详情作用域内的 `getByRole("img")` 同时命中「内容图 + 图标」。

### 为什么难发现

- 功能与无障碍上一切正常（图标本就该有可访问名），只在 e2e 的角色定位与计数上暴露；
- 计数类只差 1，很容易被误判成「图片数量算错」而去改断言 —— 这正是要避免的方向（应改定位，而非迁就断言）。

### 修法与验证

- 给图标换一个更贴切的角色：`role="status"`（可访问名仍由 `aria-label` 提供），e2e 的图标断言改为 `getByRole("status", { name: "已建立相似度向量" })`；
- 此后 `getByRole("img")` 在详情里就等于「内容图」，`toHaveCount(count)`、`.nth(N)` 语义都直白；
- 全量 e2e 73 条通过（`pnpm check` + `sentrux` 同绿）。

### 后续参考 / 通用约束

- 后续该徽标已从详情页下线：向量状态改由相似度检索入口的 `aria-disabled` 表达，`img` 角色冲突随之消失；本条保留作「同一角色两种语义」的排查范例。
- **同一个 `role` 被两种语义不同的元素共用时，基于角色的定位与计数都会被污染**：宁可给元素一个更精确的角色（本仓 `role="img"` 只有图标这一处在用，改动成本极低），也不要靠 `getByAltText(/.+/)` 这类「看不出在找什么」的写法绕过 —— 后者可读性差，是把问题藏起来而不是解决。
- 反向约束：新增 `role="img"` / `role="button"` 这类共享角色的**装饰性**元素前，先想清它会不会与既有语义元素撞车。

## 35. 非法正则把列表拖进重试风暴：失败块必须标记放弃

### 现象

主页搜索开启正则后输入 `(`（未闭合分组），界面像卡住；`paim.log` 每 10ms 刷一对：

```text
[FE] [PagedBlocks:image] 块加载失败且已放弃重试 0 正则表达式无效：regex parse error ...
[FE] [PagedBlocks:image] 块加载失败且已放弃重试 1 ...
```

### 根因

- SQLite 标量函数 `regexp` 编译失败 → 命令 reject；
- `usePagedBlocks.loadBlock` 重试 1 次后只记 `attempts`，`ensureRange` 不检查它，可见区每次变化都会重新拉起失败块；
- 失败块永远进不了 `blocks`，于是形成 10ms 一次的重试风暴，IPC + 日志写入把主线程拖住。

### 修法

- 后端：非法 / 超长模式按「不匹配」返回 `false`（查询 0 行、列表进空态），不把语法错误沿 IPC 抛给前端；编译失败结果进**负缓存**，只在首次记一条 WARN（否则全表每行都重新解析）。
- 前端：`abandoned` 集合标记重试耗尽的块 —— `loadBlock` 直接返回、`ensureRange` 跳过、`reload`（条件变化）清空。
- `e2e/22` 改为断言非法正则 → 0 条 + 空态「非法正则表达式」（不再断言错误条 / 关闭正则）；分页接口在进 SQL 前调用 `regexp::validate`，非法时直接返回空结果并回传 `invalid_regex` 标记 —— 语法错误必须与「真的没有匹配」区分开，否则用户会以为搜不到。

### 后续参考 / 通用约束

- 任何「按可见区自动补块」的加载器都必须有**失败终止条件**（attempts / abandoned），否则一个恒失败的请求会被渲染循环放大成风暴。
- 用户输入可以直接驱动昂贵操作（全表正则）时，优先让「输入非法」退化为正常业务结果（空集），而不是错误路径。

## 36. 相似结果页首行缩略图破图：把磁盘路径当 `<img src>`，而且只有一个入口坏

### 现象

从「提示词详情 → 关联图右下角图标」进入相似结果页，首行搜索源缩略图是破图（48px 位置只有破图标 / 灰框）；同一张图在提示词详情的关联图列表、图像详情里都显示正常。另外三个入口（图像详情大图、图像详情提示词内容、提示词详情内容）全正常。

### 根因

- 后端 `list_related_images` 返回的 `RelatedImage.src` 是 `data_path(data_dir, relative_path)` 的**磁盘绝对路径**（Windows 反斜杠）；详情渲染时靠 `absolutePathToAssetUrl` 转成 WebView URL 才可用。
- 关联图入口发起检索时把 `img.src` 原样塞进结果页的 `sourceThumb`，结果页直接 `<img :src="sourceThumb">` → 浏览器把它当无效 URL，解码失败。
- 另外三个入口：图像详情传的是主页那份 `thumbs`（已转好的 asset URL），两个提示词源不传、由结果页按 id 自取 → 只有这一条路径坏；结果页里 Image 源的「自己取」分支也因此长期没被执行过。

### 为什么难发现

- 破图在 Playwright 眼里同样是**可见**元素，原用例只断言了首行文案（文件名），断不到图；
- 四个入口只有一个坏，手工点其它入口全绿时极易判定「功能正常」；
- 缩略图只有 48px，破图在视觉上像「还没加载完」。

### 修法与验证

- 收口成「只传 id」：删掉 `SimilarQuery.sourceThumb` 与结果页的 `sourceThumb` prop / 二选一逻辑，两个详情都不再传图。取图命令做成两侧同形（新增 `get_image_thumbs`，与 `get_prompt_thumbs` 同签名，都返回 `thumbnail_path` 原值），再由 `src/utils/thumbUrls.ts` 的 `resolveThumbUrls(kind, ids)` 统一「取相对路径 → 缺图自愈 → 拼 asset URL」；结果页源缩略图、两栏结果卡片、合并弹窗共用这一条通路（图像侧原先还要 `imageCardsByIds` 读整卡取一个字段）。
- 回归用例：e2e/11「结果页源缩略图：四个入口都显示正常」——每个入口开结果页后断言缩略图 `naturalWidth > 0`（给该图补 `aria-label="搜索源缩略图"` 作语义定位），不关心 URL 形态。

### 后续参考 / 通用约束

- 跨组件传图只传 id 或**已经转换好**的 URL；`absolutePathToAssetUrl` 对已转换的 `asset.localhost` URL **不幂等**，别指望接收端兜底规范化。
- e2e 断言图片是否真的加载，必须看解码结果（`naturalWidth` / `complete`）：`toBeVisible()` 对破图恒真。

## 37. 带 alpha 的 WebP 写入 EXIF 后整图解码失败（右键压缩 → 详情破图）

### 现象

原图是 720×1280、PNG color type 6（RGBA，带 workflow `tEXt`）。右键「压缩并替换 PNG」后，详情大图破图（`alt` 显示文件名），缩略图与相似度预处理也拿不到图；同一张图用 Python 版（Pillow + piexif）压缩则一切正常。

### 排查过程

1. 两个产物的 **像素数据逐字节相同**：`ALPH`（2272 B）与 `VP8 `（228930 B）的 sha1 完全一致，`VP8X` 的 flags 与画布也一致 → 不是编码参数 / 质量 / alpha 处理问题。
2. 唯一的结构差异是 **chunk 顺序**：
   - Rust：`VP8X → ALPH → EXIF → VP8 `
   - Python：`VP8X → ALPH → VP8  → EXIF`
3. A/B：把 Rust 产物的 `EXIF` 块**只挪到末尾**（其余字节不动，文件长度不变）→ Pillow 立刻能解码；原文件报 `OSError: could not create decoder object`。

### 根因

- WebP 规范要求图像数据块（`VP8`/`VP8L`）紧跟 `VP8X`/`ALPH`，元数据（`EXIF`/`XMP`）放最后；libwebp 的 demux 按此顺序解析，顺序不对直接判非法容器（Chromium / WebView2 / Pillow / `image` crate 共用 libwebp）。
- `little_exif 0.6.23` 的 `pre_exif_chunks = ["VP8X", "VP8", "VP8L", "ICCP", "ANIM"]` **漏了 `ALPH`**；循环在 `ALPH` 处停止，把 `EXIF` 插到了图像数据之前。
- 无 alpha 的图（libwebp 输出简单 `VP8 `，或 `VP8X → VP8`）两个块都在白名单里，EXIF 落在 `VP8` 之后 → 正常；所以**只有带 alpha 通道的图**会坏。
- 同一段逻辑在 `little_exif` 里有**两份**（`src/webp/vec.rs` 与 `src/webp/file.rs`），`Metadata::write_to_file` 实际走 `file.rs`——只改 `vec.rs` 无效（本地补丁实验踩过）。

### 为什么难发现

- 破图在 Playwright 里同样是**可见**元素；`e2e/28` 只断言详情里出现 `.webp` 文案与 `src` 匹配 `asset.localhost`，破图照样通过。
- 只有「带 alpha + 带 workflow」的图才会走到这条路径，普通截图（无 alpha）压缩后完全正常。

### 修法

- 不再用 `little_exif` 写 WebP（依赖一并移除），改由 `image_service::write_webp_workflow` 按 RIFF 规范自行组装：
  1. 解析 chunk 列表，去掉可能存在的旧 `EXIF`；
  2. 没有 `VP8X`（无 alpha 的简单格式）时，按 `VP8` 关键帧头 / `VP8L` 头解析画布尺寸并补一个 `VP8X`；
  3. 置 `VP8X` 的 EXIF 标志位（`0x08`）；
  4. 自拼最小 TIFF（一条 `ImageDescription` 0x010e，ASCII、小端）作为 `EXIF` 载荷，**追加到末尾**；
  5. 重写 RIFF 长度。
- 单测（`webp_workflow_appends_exif_after_image_data` / `webp_workflow_adds_vp8x_for_simple_vp8`）：用与线上同一套编码参数生成 WebP，写 workflow 后断言「`image` 能解码 / EXIF 在图像数据之后 / 标志位已置 / 简单格式补出的 VP8X 画布正确」。
- e2e/28 新增「RGBA + workflow 的 PNG：压缩后详情图必须真的解码」：`writePng(..., { alpha: true, workflow })` 生成带 tEXt 的 RGBA 源图（普通 RGB 图不写 EXIF，覆盖不到这条路径），压缩后断 `naturalWidth > 0`。已用「把 EXIF 插到 `ALPH` 之后」的临时实现验证该用例会红。
- 模拟回归的位置要选对：**EXIF 紧跟 `VP8X`（ALPH 之前）时 libwebp 仍能解码**，只有夹在 `ALPH` 与 `VP8` 之间才判非法——所以临时改坏时必须插到 `ALPH` 之后，否则会得到「假通过」。

### 通用约束

- 往 WebP 写元数据，**顺序是硬约束**：图像数据在前、`EXIF`/`XMP` 在末尾；不要信任只改「文件头 + 追加块」的第三方实现。
- 改完容器必须用真实解码器验证（`image::load_from_memory` / Pillow），`<img>` 可见或 `src` 匹配都不算数。

## 38. 大 WebP 解码：先解整幅再缩小 → 改为 libwebp 缩放解码

### 背景

库里绝大多数是 WebP，三条后端链路都要「解码 → 缩小」：

- 导入：`image_service::prepare_files`（拿尺寸 + 生成 200×200 缩略图）；
- 缩略图自愈/重建：`thumbnail_service::build_thumbnail`；
- 相似度预处理：`similarity_service::prepare_image`（长边 1024）。

旧实现统一 `image::open`（`image 0.25` → `image-webp` 纯 Rust）解出**整幅 RGBA**，再 `resize_to_fill` / `resize`。一张 3000×2000 的图，中间态就是 24 MB，且解码像素量是目标的两百多倍。

### 改法

- WebP 分支：`WebPDecode` + `WebPDecoderOptions`（`use_cropping` 先裁、`use_scaling` 后缩、`use_threads=1`），直接产出目标尺寸的 RGBA；
- 尺寸：`WebPGetFeatures` 只解析头部，不解码像素；
- **非 WebP、或 libwebp 任何失败（含损坏文件）→ 回退 `image::open`**，保持旧行为；
- 小图（任一边 < 目标）不走进缩放分支，仍由 `image` 放大到 200×200（与旧实现一致）；
- 抽出统一入口：`cover_thumb(path, size)` / `long_side_source(path, target)` / `image_dimensions(path)`，调用点不再自己拼「解码 + 缩放」。

### 实测（debug 构建，3000×2000 WebP → 200×200）

|            | 旧（全解 + Triangle 缩放） | 新（libwebp 裁剪+缩放）   |
| ---------- | -------------------------- | ------------------------- |
| 耗时       | 3237 ms                    | 84 ms                     |
| 解码像素量 | 3000×2000（24 MB RGBA）    | 裁剪后 ~200×200（160 KB） |

（debug 下 `image-webp` 尤其慢，release 的倍数会小一些，但「少解两百倍像素」是结构性差异。）

### 注意

- **lossless（VP8L）**：libwebp 用逐行 rescaler，内存降、CPU 与全解差不多；不要期待同样的时间倍数。
- **重采样器变了**：缩略图像素与旧实现有极小差异（测试用均值/中心像素 ±6/±12 容差覆盖）；相似度向量也会随之变化，若要求新旧完全一致需重建向量。
- 带 alpha 的图仍走 `MODE_RGBA`，缩略图交 JPEG 前再丢 alpha，与旧行为一致。
- 契约测试在 `image_ops.test.rs`：尺寸、比例、放大回退、lossless、损坏文件、与参考实现的像素近似、导入生成的缩略图 200×200。

### 通用约束

- 解码前先问「要多大的图」：能缩放解码就不要全解；纯 Rust 解码器（`image-webp`）在大图上远慢于 libwebp。
- 替换解码器必须保留**回退路径**与**行为契约测试**（尺寸/比例/放大/损坏/alpha），否则一次格式边角就会变成线上白图。

## 39. 新插入引用在保存前预览显示「已删除」

### 现象

笔记编辑态点「添加引用」并插入图像 / 提示词后，分栏预览里出现「图像已删除」/「提示词已删除」；保存后阅读态却正常显示。

### 根因

预览用的 `imageRefs` / `promptRefs` 只从已保存的 `detail` 映射构造。插入引用只改 `draftContent`，草稿里的新 id 没有对应渲染字段；`noteRender.ts` 把「没有映射」和「目标已软删」合并成同一个 chip。

### 为什么难发现

原 e2e 35 在插入引用后直接保存，只断言保存后的阅读态；保存后 `detail` 被刷新，新引用映射齐全，测试因此全绿。症状只在保存前出现。

### 修法与验证

- 选择器在 `confirm` 时带回 file_name / relative_path / title / content；`onPickerConfirm` 写入 `draftImageRefs` / `draftPromptRefs`。
- `imageRefs` / `promptRefs` 在已保存映射上叠加草稿映射，保存 / 取消后清空。
- e2e 35 在保存前正向断言：预览里的 `<img>` 有正确 alt、asset src、`naturalWidth=2`；提示词卡片包含标题和正文，正文点击不跳转、右上按钮打开详情。

### 通用约束

实时预览的输入若来自「尚未落库」的草稿，预览映射必须与已保存映射分开；不要假设写库前的 id 能在已保存详情里查到。

## 40. 状态栏元素存在却被 Playwright 判 hidden

### 现象

底部状态栏的 `<div role="status">` 在 DOM 中，computed `display:flex`、`visibility:visible`，但 `toBeVisible()` 一直报 hidden。

### 根因

状态节点初始为空，既没有内容也没有最小宽高，bounding box 为 0；Playwright 按渲染盒判定可见性，因此认为 hidden。

### 为什么难发现

外层 footer 有固定高度且可见，role / aria-label 都在；从 DOM 看「状态栏已经渲染」，容易误判成定位器或时序问题。

### 修法与验证

- 给状态节点 `min-w-24 min-h-4`，即使文案尚未出现也占住可渲染区域。
- 用诊断用例打印 computed style 与 `getBoundingClientRect()`，确认 `96×16` 后再重跑 e2e。

### 通用约束

空的状态 / 徽标容器要显式给最小尺寸；UI 自动化报 hidden 时先查 computed style 与 rect，不要靠加等待或换定位器猜。

## 41. 主页拖拽加标签后同侧详情仍是旧标签

### 现象

图像 / 提示词主页把筛选区标签拖到卡片后，主页卡片与「无标」计数会刷新，但重开同侧详情时仍显示旧标签列表。

### 根因

`useTagDragToCard` 与 `useBatchTagAdd` 成功后注入的 `afterChange` 只清**对侧详情快照**：

- 图像主页拖拽 → 清 `relatedImagesCache`（提示词详情持有的图像快照）；
- 提示词主页拖拽 → 清 `relatedPromptsCache`（图像详情持有的提示词快照）。

本侧详情标签来自另一组缓存：`imageTagsCache` / `promptTagsCache`。详情先打开过一次后缓存了空标签，拖拽写库只更新主页的 `tagNames`，没有清本侧缓存，重开详情命中旧值。

### 为什么难发现

现有 e2e 52 已经覆盖「改标签后**对侧**详情重开同步」，所以测试看起来像覆盖了跨详情同步；但它没覆盖同侧详情，e2e 13 的拖拽用例也只断言主页计数。两条入口都只刷新了主页，缺的是「写库成功 → 全部相关详情缓存失效」这个收口点。

### 修法与验证

- 在 `src/views/tagInvalidation.ts` 收口 `invalidateAfterTagAdd(domain)`：清本侧 `imageTagsCache` / `promptTagsCache`，并清对侧详情快照。
- 图像 / 提示词主页的拖拽与批量入口统一传这个失效函数；标签管理保存继续走 `invalidateAfterTagManager`（额外清候选）。
- 新增 e2e 51：先打开同侧详情写入空标签缓存，再拖拽加标签，重开详情断言新标签可见。
- 把 `dragTagToCard` 下沉到 `e2e-helpers.ts`，e2e 13 与 51 共用，避免拖拽助手散落。

### 通用约束

标签写入口的刷新要分成两件事：主页视图重载与详情缓存失效。新增入口时不能只调 `reloadTagViews()`；判断依据是「哪些详情缓存里含有刚改的实体字段」，而不是只判断主页当前显示了什么。
