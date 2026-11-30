<script setup lang="ts">
import {
  computed,
  nextTick,
  onActivated,
  onDeactivated,
  onMounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import { relativePathToAssetUrl } from "@/utils/assetUrl";
import { commands, type Prompt, type PromptCard, type TagGroup, type TagItem } from "@/bindings";
import { useToast } from "@/components/useToast";
import { log } from "@/utils/logger";
import { formatLocalTime } from "@/utils/date";
import { useGridColumns } from "@/utils/gridColumns";
import {
  readLocalStorageBoolean,
  readLocalStorageNumber,
  readLocalStorageString,
  writeLocalStorageBoolean,
  writeLocalStorageNumber,
  writeLocalStorageString,
} from "@/utils/localStorage";
import { parseSearch } from "@/utils/searchQuery";
import { isPlaceholder, usePagedBlocks, type Placeholder } from "@/composables/usePagedBlocks";
import { usePageStaleReload } from "@/composables/usePageStaleReload";
import { useBatchTagAdd } from "@/features/tag/useBatchTagAdd";
import { useBatchSelection } from "@/composables/useBatchSelection";
import { useHomeShortcuts } from "@/composables/useHomeShortcuts";
import { useItemToggle } from "@/composables/useItemToggle";
import { SPECIAL_TAG_NAMES } from "@/features/tag/specialTags";
import NewPromptModal from "@/features/prompt/components/NewPromptModal.vue";
import PromptDetailModal from "@/features/prompt/components/PromptDetailModal.vue";
import SimilarSearchModal from "@/features/similarity/SimilarSearchModal.vue";
import NestedDetailSlots from "@/components/NestedDetailSlots.vue";
import { provideNestedDetails } from "@/composables/useNestedDetails";
import MediaCard from "@/components/MediaCard.vue";
import CardSizeSlider from "@/components/CardSizeSlider.vue";
import SearchBar from "@/components/SearchBar.vue";
import SortGroup from "@/components/SortGroup.vue";
import TagManagerModal from "@/features/tag/components/TagManagerModal.vue";
import TagFilterPanel from "@/features/tag/components/TagFilterPanel.vue";
import { useCardTagAdd } from "@/features/tag/useTagDragToCard";
import BatchActionBar from "@/components/BatchActionBar.vue";
import ConfirmDialog from "@/components/ConfirmDialog.vue";
import CustomScrollBar from "@/components/CustomScrollBar.vue";
import VirtualGrid from "@/components/VirtualGrid.vue";
import TrashOverlay from "@/components/TrashOverlay.vue";
import { useGridScrollSync, type GridScrollPayload } from "@/components/useGridScrollSync";
import { useThumbnailSelfHeal } from "@/features/image/useThumbnailSelfHeal";
import { invalidateImageSidePromptSnapshots } from "@/views/detailEntityInvalidation";
import { invalidateAfterTagManager } from "@/views/tagInvalidation";
import {
  ensurePromptThumbnails,
  type ThumbnailEnsureFixed,
} from "@/features/prompt/api/thumbnails";
import { applyThumbFix } from "@/utils/thumbFix";
import { markPageStale } from "@/utils/crossPageCache";
import { ensureTagCandidates, mergeTagNames, tagCandidates } from "@/features/tag/useTagCandidates";

const { showToast } = useToast();
// 嵌套详情栈：图像 / 提示词各至多一个槽（由 <NestedDetailSlots> 渲染），详情弹窗只调 openNested
// （槽位模型见 docs/开发经验.md 第 5 节）
const nested = provideNestedDetails(showToast);

/** 搜索输入防抖：筛选下推后端后，每次输入都会触发一次查询 */
const KEYWORD_DEBOUNCE_MS = 300;

const SORT_KEY = "prompt.sortBy";
const SORT_DESC_KEY = "prompt.sortDesc";

const SORT_OPTIONS = [
  { value: "updatedAt", label: "更新时间" },
  { value: "createdAt", label: "创建时间" },
  { value: "title", label: "标题" },
  { value: "random", label: "随机" },
];

// 显示列数，localStorage 持久化（范围/持久化逻辑见 utils/gridColumns）
const { columns, setColumns } = useGridColumns("prompt", 5);

const keyword = ref("");
// 正则搜索开关（持久化）：开启后关键词按正则匹配（后端 Rust regex，线性时间、无 lookaround）
const REGEX_MODE_KEY = "paim.search.regex.prompt";
const regexMode = ref(readLocalStorageBoolean(REGEX_MODE_KEY, false));
function setRegexMode(v: boolean) {
  regexMode.value = v;
  writeLocalStorageBoolean(REGEX_MODE_KEY, v);
}
function toggleRegexMode() {
  setRegexMode(!regexMode.value);
}

const sortBy = ref(readLocalStorageString(SORT_KEY, "updatedAt", { emptyAsFallback: true }));
const sortDesc = ref(readLocalStorageBoolean(SORT_DESC_KEY, true));
function setSortBy(v: string) {
  if (v === "random") ensureRandomSeed();
  sortBy.value = v;
  writeLocalStorageString(SORT_KEY, v);
}
function toggleSortDesc() {
  sortDesc.value = !sortDesc.value;
  writeLocalStorageBoolean(SORT_DESC_KEY, sortDesc.value);
}

// 随机排序种子：同 seed 同集合得同一全序（后端分页稳定）；洗牌才换种子，跨会话持久化
const RANDOM_SEED_KEY = "prompt.randomSeed";
const randomSeed = ref(readLocalStorageNumber(RANDOM_SEED_KEY, 0));
function newRandomSeed(): number {
  return 1 + Math.floor(Math.random() * 2_147_483_646);
}
function setRandomSeed(v: number) {
  randomSeed.value = v;
  writeLocalStorageNumber(RANDOM_SEED_KEY, v);
}
function ensureRandomSeed() {
  if (randomSeed.value <= 0) setRandomSeed(newRandomSeed());
}
/// 洗牌：换一批随机顺序；还没在随机模式时顺手切过去 —— 一个按钮就是随机排序的入口
function reshuffleRandom() {
  setRandomSeed(newRandomSeed());
  if (sortBy.value !== "random") setSortBy("random");
}
// 持久化的是随机、但种子丢了（旧数据 / 被清）时补种，别停在 seed=0 的固定序
if (sortBy.value === "random") ensureRandomSeed();

const tagNames = shallowRef<Record<string, string[]>>({});
// 卡片背景缩略图 URL：按需取（提示词背景取关联首图，无法随列表行内返回），
// 只保留已加载块内的条目，规模随块缓存有界
const thumbs = shallowRef<Record<string, string>>({});
// 悬停原图预览用的「关联首图 id」：与卡片背景同一条后端 SQL（同一行、同一张图），
// 生命周期与 thumbs 一致（随块加载、随块淘汰）
const firstImageIds = shallowRef<Record<string, string>>({});
/** 数据目录：应用运行期不变，取过一次即复用（后端只回相对路径，拼 URL 用） */
const dataDir = ref("");
/** 已请求过的提示词 id（含取不到背景的）：块内不重复请求，随块淘汰一并忘记 */
const thumbTried = new Set<string>();

// —— 特殊标签（虚拟筛选）——
// 命中判定已下推后端（domain/list_query.rs 镜像此名单），前端只声明本页启用的名单
const SPECIAL_TAGS = [
  SPECIAL_TAG_NAMES.favorite,
  SPECIAL_TAG_NAMES.multiImage,
  SPECIAL_TAG_NAMES.noImage,
  SPECIAL_TAG_NAMES.noTag,
  SPECIAL_TAG_NAMES.noVec,
  SPECIAL_TAG_NAMES.singleLang,
  SPECIAL_TAG_NAMES.safe,
  SPECIAL_TAG_NAMES.unsafe,
];

// 特殊标签命中数：由后端一次聚合（基于全部未删除提示词，与当前筛选无关）
const specialTagsCounts = ref<Record<string, number>>({});
async function loadSpecialTagsCounts() {
  try {
    specialTagsCounts.value = await commands.promptSpecialTagsCounts();
  } catch {
    // 计数失败不影响浏览，保留上次结果
  }
}

const selectedTags = ref<string[]>([]);
// 标签筛选反选（不持久化：与 pm 一致，避免下次打开莫名筛掉内容）
const invertedTagFilter = ref(false);

// —— 虚拟网格 + 自定义滚动条 ——
const {
  gridRef,
  scrollIndex,
  pageSize: gridPageSize,
  onGridScroll,
  onScrollbarSeek,
  backToTop,
  restoreSaved,
} = useGridScrollSync(() => total.value);

// 懒自愈：可见窗口稳定后按提示词校验其卡片背景（背景取关联首图，后端据此解析到图像），
// 修复项直接带回新路径，只需刷新这几张卡片
const visibleIds = computed(() => {
  const start = Math.max(0, scrollIndex.value);
  const count = Math.max(1, gridPageSize.value);
  // 未加载的块是占位项，跳过（等它加载完由下一轮窗口变化再校验）
  return pageItems.value
    .slice(start, start + count)
    .filter((x): x is Prompt => !isPlaceholder(x))
    .map((p) => p.id);
});
const { scheduleCheck: scheduleThumbCheck, resetChecked: resetThumbChecked } = useThumbnailSelfHeal(
  visibleIds,
  onThumbsFixed,
  ensurePromptThumbnails,
);

/** 已加载（非占位）提示词的 id：缩略图按块取，只在这些 id 上构建映射 */
function loadedPromptIds(): string[] {
  return pageItems.value.filter((x): x is Prompt => !isPlaceholder(x)).map((p) => p.id);
}

/** 与块淘汰同步：丢掉离开已加载块的 URL 与请求记忆，避免映射随滚动过的条目无限增长 */
function pruneThumbs(keep: Set<string>) {
  const map = { ...thumbs.value };
  let changed = false;
  for (const id of Object.keys(map)) {
    if (keep.has(id)) continue;
    delete map[id];
    thumbTried.delete(id);
    changed = true;
  }
  for (const id of Array.from(thumbTried)) if (!keep.has(id)) thumbTried.delete(id);
  if (changed) thumbs.value = map;

  // 首图 id 与 thumbs 同生命周期：离开已加载块就丢，避免映射随滚动无限增长
  const idMap = { ...firstImageIds.value };
  let idsChanged = false;
  for (const id of Object.keys(idMap)) {
    if (keep.has(id)) continue;
    delete idMap[id];
    idsChanged = true;
  }
  if (idsChanged) firstImageIds.value = idMap;
}

/** 按需取缩略图 URL 并并入映射（已请求过的不重复请求，含取不到背景的） */
async function loadThumbsFor(ids: string[]) {
  const need = ids.filter((id) => !thumbTried.has(id));
  if (need.length === 0) return;
  let dir: string;
  try {
    dir = dataDir.value || (await commands.getDataDir());
    dataDir.value = dir;
  } catch {
    return; // 取不到数据目录不记入 tried，下次窗口变化重试
  }
  try {
    // 首图 id 与缩略图同一批取（后端同一条 SQL）：卡片背景是哪张，悬停就预览哪张的原图。
    // id 请求失败不影响背景显示（降级为「该批卡片不预览」），故单独 catch 成空映射
    const idPromise = commands.getPromptFirstImageIds(need).catch(() => ({}));
    const [raw, ids] = await Promise.all([commands.getPromptThumbs(need), idPromise]);
    const map = { ...thumbs.value };
    for (const k of Object.keys(raw)) map[k] = relativePathToAssetUrl(dir, raw[k]);
    thumbs.value = map;
    firstImageIds.value = { ...firstImageIds.value, ...ids };
  } catch {
    return; // 失败不记入 tried，下次窗口变化重试
  }
  for (const id of need) thumbTried.add(id);
}

/** 块变化（加载 / 淘汰）后同步缩略图映射 */
function syncThumbs() {
  const ids = loadedPromptIds();
  pruneThumbs(new Set(ids));
  void loadThumbsFor(ids);
}

// 自愈后：只把带回新路径的提示词并入映射（后端回相对路径；cache-buster 见 applyThumbFix）。
function onThumbsFixed(fixed: ThumbnailEnsureFixed[]) {
  if (!dataDir.value || fixed.length === 0) return;
  thumbs.value = applyThumbFix(dataDir.value, thumbs.value, fixed);
}

function handleGridScroll(p: GridScrollPayload) {
  onGridScroll(p);
  // 按可见区间补齐所需块（内部含相邻块预取）
  ensureRange(scrollIndex.value, scrollIndex.value + Math.max(1, gridPageSize.value) - 1);
  scheduleThumbCheck();
}

/** 详情内容已变（无载荷，不再原地换实体）：详情开着时不重拉（列表被遮挡，且重载会把整列清成占位），
 *  只置脏、关闭详情时统一按需重拉一次；内容/关联变化同时影响图像主页，故一并跨页标脏。
 *  详情就地改了对象字段，浅响应列表不会因此重渲染，需用 touch() 通知依赖者 */
function onDetailChanged() {
  detailDirty.value = true;
  touch();
  markPageStale("images");
  // 本页详情里改的内容/标签也会显示在图像详情的关联提示词里 → 作废对侧持有的提示词快照
  invalidateRelatedPromptsCache();
}

// 标签筛选区分组数据
const tagGroups = ref<TagGroup[]>([]);
const allTags = ref<TagItem[]>([]);

// 每个标签关联的提示词数：直接取后端 count（只统计未删除提示词）
const tagCounts = computed(() => {
  const counts: Record<string, number> = {};
  for (const t of allTags.value) counts[t.name] = t.count;
  return counts;
});

// 搜索关键词防抖：排序/筛选已下推后端，每次输入都会触发一次查询
const debouncedKeyword = ref("");
let keywordTimer: ReturnType<typeof setTimeout> | null = null;
watch(keyword, (v) => {
  if (keywordTimer) clearTimeout(keywordTimer);
  keywordTimer = setTimeout(() => {
    keywordTimer = null;
    debouncedKeyword.value = v;
  }, KEYWORD_DEBOUNCE_MS);
});

/** 当前查询条件（分页与取 id 共用同一份，避免两处漂移） */
function currentQuery() {
  // `/.../` 包裹或开关打开 → 后端正则匹配；空输入始终不过滤（mode 回落 Substring）
  const { search, mode } = parseSearch(debouncedKeyword.value, regexMode.value);
  return {
    offset: 0,
    limit: 0,
    search,
    search_mode: mode,
    tags: selectedTags.value,
    inverted: invertedTagFilter.value,
    sort: sortBy.value,
    desc: sortDesc.value,
    seed: sortBy.value === "random" ? randomSeed.value : null,
  };
}

// 主页列表：排序 / 搜索 / 标签筛选（含特殊标签）全部由后端完成，前端按块持有，
// 只保留最近用到的块（LRU），未加载位置是占位对象（模板渲染骨架）。
const {
  items: pageItems,
  total,
  loading: listLoading,
  error: listError,
  invalidRegex,
  ensureRange,
  reload: reloadBlocks,
  replaceItem,
  touch,
} = usePagedBlocks<PromptCard>({
  label: "prompt",
  load: async (offset, limit) => {
    const page = await commands.listPromptsPage({ ...currentQuery(), offset, limit });
    // 后端字段是 snake_case：转成块层使用的 camelCase 标记（非法正则 → 空结果而非「无匹配」）
    return { ...page, invalidRegex: page.invalid_regex };
  },
});

// 筛选 / 排序 / 搜索（含模式切换）变化：数据在后端重排，前端无法增量调整——回到顶部并整体重拉
watch(
  [debouncedKeyword, regexMode, sortBy, sortDesc, selectedTags, invertedTagFilter, randomSeed],
  async () => {
    backToTop();
    await reloadBlocks();
    scheduleThumbCheck();
  },
);

// 块加载 / 淘汰后同步缩略图映射，并检查新出现的可见项
watch(pageItems, () => {
  syncThumbs();
  scheduleThumbCheck();
});

// 空态与 pm 对齐：搜索无结果 / 标签筛选无结果 / 暂无数据（附上手引导）三态
const emptyState = computed(() => {
  // 非法正则在进入 SQL 前已被拦截：必须与「真的没有匹配」区分开
  if (invalidRegex.value) {
    return { main: "非法正则表达式", sub: "修改表达式或关闭正则后重试" };
  }
  const kw = keyword.value.trim();
  if (kw) {
    const { search, mode } = parseSearch(kw, regexMode.value);
    if (mode === "Regex") {
      return {
        main: `未找到匹配 /${search}/ 的提示词（正则）`,
        sub: "整词写 \\bsole\\b；不支持 (?=) (?<=)",
      };
    }
    return {
      main: `未找到匹配"${kw}"的提示词（已搜索：标题、内容、翻译、备注、标签）`,
      sub: "搜索无结果",
    };
  }
  if (selectedTags.value.length > 0) {
    return {
      main: `没有符合标签"${selectedTags.value.join(", ")}"的提示词`,
      sub: "筛选无结果",
    };
  }
  return { main: "暂无提示词，点击左上角「新建提示词」开始添加。", sub: "" };
});

// row4 随排序依据动态显示
function rowInfo(p: PromptCard): { label: string; value: string } {
  switch (sortBy.value) {
    case "createdAt":
      return { label: "创建时间", value: formatLocalTime(p.created_at) };
    case "title":
      return { label: "标题", value: p.title };
    case "random":
      // 随机序没有排序值可展示：固定显示标题，便于在随机排列里认出卡片（标题由后端保证非空）
      return { label: "标题", value: p.title };
    default:
      return { label: "更新时间", value: formatLocalTime(p.updated_at) };
  }
}

// 切换收藏（单张/批量，逻辑与图像页共用）
const { toggleOne, toggleBatch } = useItemToggle<PromptCard>({
  domain: "prompt",
  patch: (p) => replaceItem(p.id, p),
  // 卡片上单张切收藏：特殊计数「收藏」是内存值，只写回列表项不会更新它
  afterToggle: loadSpecialTagsCounts,
  showToast,
});
function toggleFavorite(p: PromptCard) {
  toggleOne(p, "is_favorite");
}
async function onBatchFavorite() {
  // 分页下前端没有全量，批量翻转后重载当前条件（若正按收藏筛选，条目会随之进出）
  if (await toggleBatch(Array.from(selectedIds.value))) {
    exitBatch();
    await loadPrompts();
  }
}

async function copyPrompt(p: PromptCard) {
  try {
    await navigator.clipboard.writeText(p.content);
    showToast("提示词已复制到剪贴板", "success");
  } catch (e) {
    showToast(`复制失败：${e}`, "error");
  }
}

const singleDeleteOpen = ref(false);
const singleDeleteTarget = ref<PromptCard | null>(null);
function requestDelete(p: PromptCard) {
  singleDeleteTarget.value = p;
  singleDeleteOpen.value = true;
}
async function doSingleDelete() {
  const p = singleDeleteTarget.value;
  singleDeleteOpen.value = false;
  singleDeleteTarget.value = null;
  if (!p) return;
  try {
    await commands.deletePrompt(p.id);
    await loadPrompts();
    // 图像主页卡片的关联提示词文案过滤回收站中的提示词，需重载
    markPageStale("images");
    invalidateRelatedPromptsCache();
    showToast(`已移入回收站「${p.title}」`, "success");
  } catch (e) {
    showToast(`移入回收站失败：${e}`, "error");
  }
}

// ---- 批量选择（与图像主页共用状态机：普通点击详情 / Ctrl 切换 / Shift 范围 / Ctrl+A 全选）----
const {
  selectedIds,
  batchOpen,
  isSelected,
  batchSelectAll,
  batchInvert,
  exitBatch,
  onCheckSelect,
  onCardClick,
} = useBatchSelection(
  () => pageItems.value,
  (i) => openDetail(i),
  // 全选 / 反选：分页下前端没有全量，由后端按当前条件返回 id
  () => commands.listPromptIds(currentQuery()),
);

// 批量添加标签（与图像主页共用逻辑）
const { batchAddTag } = useBatchTagAdd({
  domain: "prompt",
  selectedIds,
  tagNames,
  exitBatch,
  reloadTagViews,
  afterChange: invalidateRelatedPromptsCache,
  afterAdd: refreshAfterTagAdded,
  showToast,
});
// 批量添加标签：成功才关闭批量添加弹窗，失败保持打开便于修改
const batchBarRef = ref<InstanceType<typeof BatchActionBar> | null>(null);
async function onBatchAddTag(tag: string) {
  if (await batchAddTag(tag)) batchBarRef.value?.closeTagDialog();
}

const batchDeleteOpen = ref(false);

function batchDelete() {
  if (selectedIds.value.size === 0) return;
  batchDeleteOpen.value = true;
}

async function doBatchDelete() {
  batchDeleteOpen.value = false;
  const ids = Array.from(selectedIds.value);
  if (ids.length === 0) return;
  try {
    for (const id of ids) {
      await commands.deletePrompt(id);
    }
    markPageStale("images");
    invalidateRelatedPromptsCache();
    showToast(`已将 ${ids.length} 个提示词移入回收站`, "success");
    exitBatch();
    await loadPrompts();
  } catch (e) {
    showToast(`批量移入回收站失败：${e}`, "error");
  }
}

// 新建弹窗
const modalOpen = ref(false);
// 详情弹窗
const detailOpen = ref(false);
const detailIndex = ref(0);
// 进入详情时生成「顺序快照」：详情停留期间计数/导航按旧顺序走，保存只更新数据不做排序重排
const detailOrder = ref<string[]>([]);
/** 详情期间的改动标记：关闭时按需重拉，无改动则不重载（避免整列被清成占位再重填的闪烁） */
const detailDirty = ref(false);
/** 模板用：占位项已由 v-if 排除，这里只做类型收窄 */
function asCard(x: PromptCard | Placeholder): PromptCard {
  return x as Prompt;
}
/** 外部入口（相似提示词结果）带进来的卡片：该提示词可能不在当前筛选 / 已加载块里，单独挂一条供详情按 id 取到 */
const detailExtra = ref<PromptCard[]>([]);
/** 详情弹窗的列表来源：已加载项（未加载块是占位，翻到时由 ensure-index 补齐对应块）+ 外部入口卡片 */
const detailPrompts = computed<PromptCard[]>(() => {
  const loaded: PromptCard[] = pageItems.value.filter((x): x is Prompt => !isPlaceholder(x));
  return detailExtra.value.length > 0 ? [...loaded, ...detailExtra.value] : loaded;
});

function openDetail(i: number) {
  nested.closeAll(); // 换底层详情：嵌套槽随之失效（槽挂在底层详情上，不能悬空）
  detailExtra.value = [];
  // 顺序快照先用当前已加载项即时打开，随后异步补全为全量 id
  const order = detailPrompts.value.map((p) => p.id);
  detailOrder.value = order;
  detailDirty.value = false;
  const item = pageItems.value[i];
  detailIndex.value = Math.max(
    0,
    item && !isPlaceholder(item) ? Math.max(0, order.indexOf(item.id)) : i,
  );
  detailOpen.value = true;
  void loadDetailOrder();
}

/** 详情顺序补全为全量 id：主页按块懒加载，索引分母与导航范围不应只等于已加载块条数 */
async function loadDetailOrder() {
  try {
    const ids = await commands.listPromptIds(currentQuery());
    // 空结果（查询期间被清空等）保留已加载顺序，避免导航列表塌成 0
    if (detailOpen.value && ids.length > 0 && detailExtra.value.length === 0) {
      detailOrder.value = ids;
    }
  } catch (e) {
    log.warn("[PromptPage] 详情顺序补全失败，沿用已加载顺序", String(e));
  }
}

/** 详情翻到未加载项：补齐其所在块（顺带预取相邻块，LRU 会淘汰较久未用的块） */
function ensureDetailIndex(index: number) {
  ensureRange(index, index);
}
function closeDetail() {
  nested.closeAll(); // 底层详情关闭：嵌套槽一并收起（它没有自己的宿主了）
  detailOpen.value = false;
  detailExtra.value = [];
  // 详情期间没有改动就不重拉：reload 会把整列清成占位再重填，纯浏览时是白闪一下
  if (!detailDirty.value) return;
  detailDirty.value = false;
  // 关闭详情后才重新同步，让更新的 updated_at 等排序生效。
  // keepContent：这里只补顺序/结果集，旧内容留到新块覆盖，避免白闪（详情改动已由本次重拉覆盖）
  loadPrompts({ keepContent: true });
  loadTagFilter();
}
/** 相似结果页里合并提示词：原两条进回收站、新条已建，收起结果页与全部详情并回主页刷新 */
function onPromptsMerged() {
  detailDirty.value = true;
  // 两条旧提示词软删、新条已建：图像详情的关联提示词列表需整池作废
  invalidateRelatedPromptsCache();
  showToast("已合并为 1 条提示词", "success");
  closeDetail();
}
// 重载：标签映射先取，随后重拉首屏块与特殊标签计数；
// 缩略图映射不整体重取——清空请求记忆后由 `pageItems` watch 按块补齐（规模随块缓存有界）
async function loadPrompts(options?: { keepContent?: boolean }) {
  log.info("[PromptPage] loadPrompts 开始");
  tagNames.value = await commands
    .getTagsMap("prompt")
    .catch(() => ({}) as Record<string, string[]>);
  thumbTried.clear();
  await reloadBlocks(options);
  await loadSpecialTagsCounts();
  // 数据重载后重置已校验记忆并检查当前可见窗口
  resetThumbChecked();
  scheduleThumbCheck();
  log.info("[PromptPage] loadPrompts 结束", "total=", total.value);
}
/// 标签关系变化后统一刷新：筛选区（标签组 / 标签源 / 普通标签计数）+ 特殊标签命中数。
/// `specialTagsCounts` 是内存值、不会随卡片列表自动更新，而打标签会让「无标」等计数变化，
/// 故凡「改了标签关系」的入口都要走它（批量添加 / 拖拽添加 / 标签管理保存）。
/// 函数声明具备提升，可安全地先于 `loadTagFilter` 的定义被上方的组合式函数引用。
async function reloadTagViews() {
  await Promise.all([loadTagFilter(), loadSpecialTagsCounts()]);
}

async function loadTagFilter() {
  try {
    // 与图像主页对称：同时刷新筛选区与卡片标签源（tagNames）
    const [data, map] = await Promise.all([
      commands.getTagData("prompt"),
      commands.getTagsMap("prompt").catch(() => ({}) as Record<string, string[]>),
    ]);
    tagGroups.value = data.groups ?? [];
    allTags.value = data.tags ?? [];
    tagNames.value = map;
    // 候选仓库：并入本域数据 + 后台补齐另一域（自动完成的下拉数据源）
    mergeTagNames(
      "prompt",
      allTags.value.map((t) => t.name),
    );
    void ensureTagCandidates();
  } catch {
    tagGroups.value = [];
    allTags.value = [];
  }
}

// 拖拽筛选区标签到卡片：快捷添加标签（激活时注册，KeepAlive 下与另一主页共用单例回调）
/// 主页添加标签（批量 / 拖拽）后的统一刷新：按当前筛选重载列表 + 刷新筛选计数。
/// 两个入口共用，避免各自维护一份重载逻辑。
async function refreshAfterTagAdded() {
  await loadPrompts();
  loadTagFilter();
}

const cardTagAdd = useCardTagAdd({
  domain: "prompt",
  tagNames,
  reloadTagViews,
  afterChange: invalidateRelatedPromptsCache,
  afterAdd: refreshAfterTagAdded,
  showToast,
});
function onModalUploaded() {
  // 新建提示词若选择了图像，图像主页卡片的关联提示词文案已变化
  markPageStale("images");
  // 新提示词可能已关联图像：图像详情的关联提示词快照需整池作废
  invalidateRelatedPromptsCache();
  loadPrompts();
  loadTagFilter();
}

// 标签管理入口
const tagManagerOpen = ref(false);
function openTagManager() {
  tagManagerOpen.value = true;
}
function onTagManagerSaved() {
  // 统一收口：本侧详情标签缓存 + 对侧详情快照 + 候选失效（见 views/tagInvalidation）
  invalidateAfterTagManager("prompt");
  reloadTagViews();
}

// —— 回收站 ——
const trashOpen = ref(false);
const trashPrompts = shallowRef<PromptCard[]>([]);
/// 回收站卡片背景：独立于主页 thumbs——主页映射只取未删图像且随块淘汰（pruneThumbs），
/// 回收站是「关系还在就显示」（关联图像也在回收站里仍显示），故单独拉取、随开关释放。
const trashThumbs = shallowRef<Record<string, string>>({});
/// 回收站一次性拉全量，背景按批取，避免万级数据拼出超大 IN 子句
const TRASH_THUMB_BATCH = 500;
const emptyTrashOpen = ref(false);
const purgeTarget = ref<PromptCard | null>(null);
const purgeConfirmOpen = ref(false);

async function loadTrash() {
  try {
    const [items, dir] = await Promise.all([
      commands.listTrashedPrompts(),
      dataDir.value ? Promise.resolve(dataDir.value) : commands.getDataDir(),
    ]);
    dataDir.value = dir;
    trashPrompts.value = items;
    const map: Record<string, string> = {};
    for (let i = 0; i < items.length; i += TRASH_THUMB_BATCH) {
      const ids = items.slice(i, i + TRASH_THUMB_BATCH).map((p) => p.id);
      const raw = await commands.getTrashedPromptThumbs(ids);
      for (const k of Object.keys(raw)) map[k] = relativePathToAssetUrl(dir, raw[k]);
    }
    trashThumbs.value = map;
  } catch {
    trashPrompts.value = [];
    trashThumbs.value = {};
  }
}
function openTrash() {
  trashOpen.value = true;
  loadTrash();
}
function closeTrash() {
  trashOpen.value = false;
  // 回收站是随开随用的临时集合，关闭即释放；下次 openTrash 会重新拉取
  trashPrompts.value = [];
  trashThumbs.value = {};
}

// 本页任何改动「提示词实体」或「提示词删除态」的入口都要作废「图像详情持有的提示词快照」：
// ① 删除 / 恢复 / 彻底删除 / 清空回收站（后端按 is_deleted 过滤关联结果，结果会变）
// ② 详情里的标题·内容·翻译·备注保存 / 标签增删（这些字段直接显示在图像详情的关联提示词里）
// 受影响图像无法精确枚举 → 整池作废（收口实现见 views/detailEntityInvalidation）。
// 只清关联提示词快照；图像自己的原图/标签快照与提示词侧的变化无关，不动。
function invalidateRelatedPromptsCache() {
  invalidateImageSidePromptSnapshots();
}

// —— 回收站批量操作（参考 pm：全部恢复无确认，清空需确认）——
// 两个入口在回收站为空时按钮即 disabled（TrashOverlay::canOperate），无需再判空
async function restoreAllTrash() {
  try {
    const restored = await commands.restoreAllPrompts();
    await Promise.all([loadTrash(), loadPrompts()]);
    markPageStale("images");
    invalidateRelatedPromptsCache();
    showToast(`已恢复 ${restored} 个提示词`, "success");
  } catch (e) {
    showToast(`恢复失败：${e}`, "error");
  }
}

function requestEmptyTrash() {
  emptyTrashOpen.value = true;
}

async function doEmptyTrash() {
  emptyTrashOpen.value = false;
  try {
    const r = await commands.emptyPromptTrash();
    trashPrompts.value = [];
    trashThumbs.value = {};
    await loadPrompts();
    markPageStale("images");
    invalidateRelatedPromptsCache();
    showToast(
      r.failures > 0 ? `已清空 ${r.count} 个（${r.failures} 个失败）` : "回收站已清空",
      "warning",
    );
  } catch (e) {
    showToast(`清空失败：${e}`, "error");
  }
}

function requestPurgePrompt(p: PromptCard) {
  purgeTarget.value = p;
  purgeConfirmOpen.value = true;
}

async function doPurgePrompt() {
  purgeConfirmOpen.value = false;
  const p = purgeTarget.value;
  purgeTarget.value = null;
  if (p) await purgePrompt(p);
}

async function restorePrompt(p: PromptCard) {
  try {
    await commands.restorePrompt(p.id);
    trashPrompts.value = trashPrompts.value.filter((i) => i.id !== p.id);
    delete trashThumbs.value[p.id];
    await loadPrompts();
    // 恢复的提示词重新出现在图像主页的关联文案里
    markPageStale("images");
    invalidateRelatedPromptsCache();
    showToast(`已恢复「${p.title}」`, "success");
  } catch (e) {
    showToast(`恢复失败：${e}`, "error");
  }
}

async function purgePrompt(p: PromptCard) {
  try {
    await commands.purgePrompt(p.id);
    // 关联关系级联删除，图像主页的关联提示词文案已变化
    markPageStale("images");
    invalidateRelatedPromptsCache();
    trashPrompts.value = trashPrompts.value.filter((i) => i.id !== p.id);
    delete trashThumbs.value[p.id];
    showToast(`已彻底删除「${p.title}」`, "success");
  } catch (e) {
    showToast(`彻底删除失败：${e}`, "error");
  }
}

// KeepAlive:数据仅在首次进入加载;激活(或设置关闭)时消费脏标记按需重载,并恢复滚动位置
// (对齐 pm 切页不重载的行为)
usePageStaleReload("prompts", () => {
  loadPrompts();
  loadTagFilter();
});
onMounted(() => {
  log.info("[PromptPage] mounted");
  loadPrompts();
  loadTagFilter();
});
onActivated(() => {
  cardTagAdd.activate();
  restoreSaved();
});
// 切走主页时退出批量模式，避免误操作；并注销卡片拖拽回调
onDeactivated(() => {
  if (detailOpen.value) closeDetail();
  else nested.closeAll();
  exitBatch();
  cardTagAdd.deactivate();
});

// ---- 页面局部快捷键（Ctrl+F 搜索、F5 刷新、Ctrl+T 标签折叠、Ctrl+A 全选；Ctrl+P/I/N 由 App 全局处理）----
const searchBarRef = ref<InstanceType<typeof SearchBar> | null>(null);
const searchInput = computed(() => searchBarRef.value?.inputEl ?? null);
const tagFilterRef = ref<InstanceType<typeof TagFilterPanel> | null>(null);
useHomeShortcuts({ searchInput, tagFilter: tagFilterRef, onSelectAll: batchSelectAll });
</script>

<template>
  <section class="relative flex h-full flex-col overflow-hidden px-6">
    <!-- 顶部固定区 -->
    <div class="shrink-0 pt-3">
      <div role="toolbar" aria-label="主页工具栏" class="mb-4 grid grid-cols-5 items-center gap-3">
        <button
          type="button"
          class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500"
          @click="modalOpen = true"
        >
          新建提示词
        </button>
        <SearchBar
          ref="searchBarRef"
          :model-value="keyword"
          :regex-mode="regexMode"
          scope="prompt"
          placeholder="搜索标题/内容/翻译/备注/标签"
          regex-placeholder="正则搜索（如 \bsole\b）"
          @update:model-value="keyword = $event"
          @update:regex-mode="setRegexMode"
        />
        <button
          type="button"
          class="rounded-lg border px-3 py-2 text-sm transition-colors border-gray-600 text-gray-200 hover:bg-gray-700"
          title="提示词回收站"
          @click="openTrash"
        >
          提示词回收站
        </button>
        <SortGroup
          :model-value="sortBy"
          :options="SORT_OPTIONS"
          :desc="sortDesc"
          :shuffle="true"
          @update:model-value="setSortBy"
          @toggle-order="toggleSortDesc"
          @reshuffle="reshuffleRandom"
        />
        <!-- 调节卡片大小（滑杆，底层仍调列数，见 components/CardSizeSlider.vue） -->
        <CardSizeSlider :model-value="columns" @update:model-value="setColumns" />
      </div>

      <!-- 标签筛选区（通用组件，按标签组分段） -->
      <TagFilterPanel
        ref="tagFilterRef"
        :domain="'prompt'"
        v-model="selectedTags"
        v-model:inverted="invertedTagFilter"
        :special-tags="SPECIAL_TAGS"
        :special-tags-counts="specialTagsCounts"
        :tag-groups="tagGroups"
        :all-tags="allTags"
        :tag-counts="tagCounts"
      >
        <template #toolbar-extra>
          <button
            type="button"
            class="rounded border px-1.5 py-0.5 text-xs transition-colors border-gray-600 text-gray-300 hover:bg-gray-700"
            title="管理标签"
            @click="openTagManager"
          >
            管理
          </button>
        </template>
      </TagFilterPanel>
    </div>

    <!-- 加载错误（如后端正则语法错误）：透出给用户，不能表现为静默空列表 -->
    <div
      v-if="listError"
      class="mb-2 flex shrink-0 items-start justify-between gap-3 rounded-lg border px-3 py-2 text-xs border-red-700/60 bg-red-900/30 text-red-300"
    >
      <span class="break-all">{{ listError }}</span>
      <button
        v-if="regexMode"
        type="button"
        class="shrink-0 rounded border px-1.5 py-0.5 transition-colors border-red-600/60 hover:bg-red-900/50"
        @click="toggleRegexMode"
      >
        关闭正则
      </button>
    </div>

    <!-- 卡片滚动区：虚拟网格 + 自定义滚动条 -->
    <div class="flex min-h-0 flex-1 gap-1">
      <div
        v-if="total === 0 && !listLoading"
        class="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed p-8 text-center border-gray-600"
      >
        <p class="text-sm text-gray-400">{{ emptyState.main }}</p>
        <p v-if="emptyState.sub" class="mt-1 text-xs text-gray-500">{{ emptyState.sub }}</p>
      </div>
      <template v-else>
        <VirtualGrid
          ref="gridRef"
          class="min-w-0 flex-1"
          :items="pageItems"
          :columns="columns"
          :gap="12"
          @scroll="handleGridScroll"
        >
          <template #default="{ item: p, index, width }">
            <!-- 未加载 / 加载失败的块：占位骨架，位置与真实卡片一致 -->
            <div
              v-if="isPlaceholder(p)"
              class="h-full w-full animate-pulse rounded-lg border border-gray-700 bg-gray-800"
            />
            <MediaCard
              v-else
              :item="asCard(p)"
              :index="index"
              :selected="isSelected(asCard(p).id)"
              :batch-open="batchOpen"
              :thumb="thumbs[asCard(p).id] ?? ''"
              :preview-image-id="firstImageIds[asCard(p).id] ?? null"
              copy-title="复制内容"
              :content="asCard(p).content"
              :tags="tagNames[asCard(p).id] || []"
              :title="rowInfo(asCard(p)).value"
              :title-tip="`${rowInfo(asCard(p)).label}：${rowInfo(asCard(p)).value}`"
              :card-size="width"
              @fav="toggleFavorite(asCard(p))"
              @copy="copyPrompt(asCard(p))"
              @delete="requestDelete(asCard(p))"
              @check="onCheckSelect($event, asCard(p).id)"
              @card-click="onCardClick"
            />
          </template>
        </VirtualGrid>
        <CustomScrollBar
          class="w-4 shrink-0"
          :total="total"
          :page-size="gridPageSize"
          :model-value="scrollIndex"
          @update:model-value="onScrollbarSeek"
        />
      </template>
    </div>

    <!-- 新建提示词弹窗 -->
    <NewPromptModal :open="modalOpen" @close="modalOpen = false" @uploaded="onModalUploaded" />

    <!-- 提示词详情弹窗（父级 v-if 强制整体卸载，避免 Teleport 残留） -->
    <PromptDetailModal
      v-if="detailOpen"
      :open="detailOpen"
      :prompts="detailPrompts"
      :order="detailOrder"
      :initial-index="detailIndex"
      :initial-keyword="keyword"
      @close="closeDetail"
      @updated="onDetailChanged"
      @ensure-index="ensureDetailIndex"
    />

    <!-- 嵌套详情槽（图像 / 提示词各至多一个；详情内发起的跳转——同类 / 跨类——都落在槽上） -->
    <NestedDetailSlots />

    <!-- 相似结果页：页面级全局单例（只保留最新一个，由栈持有查询源）。
         渲染在页面顶层 → 宿主详情被替换/关闭都不影响它；点结果在本页之上开详情，本页保留在下面 -->
    <SimilarSearchModal
      v-if="nested.similar.value"
      :open="true"
      :source-kind="nested.similar.value?.sourceKind ?? 'Prompt'"
      :source-id="nested.similar.value?.sourceId ?? ''"
      :source-name="nested.similar.value?.sourceName"
      :source-text-kind="nested.similar.value?.sourceTextKind"
      @close="nested.closeSimilar()"
      @open-image="(id) => nested.openNested('image', id)"
      @open-prompt="(id) => nested.openNested('prompt', id)"
      @merged="onPromptsMerged"
    />

    <!-- 删除确认 -->
    <ConfirmDialog
      :open="singleDeleteOpen"
      title="删除到回收站"
      :message="`确定将提示词「${singleDeleteTarget?.title || '（无标题）'}」移入回收站？`"
      confirm-text="移入回收站"
      danger
      @confirm="doSingleDelete"
      @cancel="
        singleDeleteOpen = false;
        singleDeleteTarget = null;
      "
    />

    <!-- 标签管理（独立组件，提示词域） -->
    <TagManagerModal
      :open="tagManagerOpen"
      domain="prompt"
      @close="tagManagerOpen = false"
      @saved="onTagManagerSaved"
    />

    <!-- 底部批量操作工具栏（通用组件，与图像页复用） -->
    <BatchActionBar
      ref="batchBarRef"
      :open="batchOpen"
      :count="selectedIds.size"
      :suggestions="tagCandidates"
      @select-all="batchSelectAll"
      @invert="batchInvert"
      @add-tag="onBatchAddTag"
      @favorite="onBatchFavorite"
      @delete="batchDelete"
      @cancel="exitBatch"
    />

    <!-- 批量删除确认弹窗 -->
    <ConfirmDialog
      :open="batchDeleteOpen"
      title="删除到回收站"
      message="确定将选中的提示词移入回收站？"
      confirm-text="移入回收站"
      danger
      @confirm="doBatchDelete"
      @cancel="batchDeleteOpen = false"
    />

    <!-- 回收站（整页，参考 pm） -->
    <TrashOverlay
      :open="trashOpen"
      title="提示词回收站"
      :items="trashPrompts"
      @close="closeTrash"
      @restore-all="restoreAllTrash"
      @empty="requestEmptyTrash"
      @restore="restorePrompt"
      @purge="requestPurgePrompt"
    >
      <template #default="{ item: p }">
        <MediaCard
          variant="trash"
          :item="p"
          :thumb="trashThumbs[p.id] ?? ''"
          :content="p.content"
          :title="p.title"
          :sub-title="`删除于 ${formatLocalTime(p.deleted_at)}`"
          :card-size="200"
          @restore="restorePrompt(p)"
          @purge="requestPurgePrompt(p)"
        />
      </template>
    </TrashOverlay>

    <!-- 彻底删除确认 -->
    <ConfirmDialog
      :open="purgeConfirmOpen"
      title="彻底删除"
      :message="`确定彻底删除提示词「${purgeTarget?.title || ''}」？此操作不可恢复。`"
      confirm-text="彻底删除"
      danger
      @confirm="doPurgePrompt"
      @cancel="purgeConfirmOpen = false"
    />

    <!-- 清空回收站确认 -->
    <ConfirmDialog
      :open="emptyTrashOpen"
      title="清空回收站"
      :message="`确定彻底删除回收站中的全部 ${trashPrompts.length} 个提示词？此操作不可恢复。`"
      confirm-text="清空"
      danger
      @confirm="doEmptyTrash"
      @cancel="emptyTrashOpen = false"
    />
  </section>
</template>
