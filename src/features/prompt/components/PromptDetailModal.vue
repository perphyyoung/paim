<script setup lang="ts">
// 提示词详情弹窗：展示/编辑标题、内容、翻译、备注，标签增删，关联图像网格查看/移除。
import { computed, nextTick, ref, toRef, watch } from "vue";
import { absolutePathToAssetUrl } from "@/utils/assetUrl";
import { commands, type PromptCard, type RelatedImage } from "@/bindings";
import { useToast } from "@/components/useToast";
import { useOpenImageLocation } from "@/components/useOpenImageLocation";
import { useItemToggle } from "@/composables/useItemToggle";
import { usePromptNormalize } from "@/composables/usePromptNormalize";
import { useTagAdd } from "@/features/tag/useTagAdd";
import TagAutocompleteInput from "@/features/tag/components/TagAutocompleteInput.vue";
import QuickTagChips from "@/features/tag/components/QuickTagChips.vue";
import { ensureTagCandidates, tagCandidates } from "@/features/tag/useTagCandidates";
import { useConfirm } from "@/components/useConfirm";
import { useDetailSnapshot } from "@/components/useDetailSnapshot";
import { useDetailSearch } from "@/composables/useDetailSearch";
import { useNestedDetails } from "@/composables/useNestedDetails";
import HighlightText from "@/components/HighlightText.vue";
import NavAndIndex from "@/components/NavAndIndex.vue";
import TagChip from "@/components/TagChip.vue";
import SimilarityIcon from "@/components/SimilarityIcon.vue";
import ContextMenu from "@/components/ContextMenu.vue";
import ConfirmDialog from "@/components/ConfirmDialog.vue";
import ImagePickerModal from "@/features/prompt/components/ImagePickerModal.vue";
import { markPageStale } from "@/utils/crossPageCache";
import { log } from "@/utils/logger";
import { relatedImagesCache } from "@/features/prompt/api/relatedImagesCache";
import { promptTagsCache } from "@/features/prompt/api/tagCache";
import { ModalZ } from "@/utils/modalZ";

const props = defineProps<{
  open: boolean;
  prompts: PromptCard[];
  /** 进入详情时的「顺序快照」：详情停留期间计数/导航/位置按此旧顺序走，不随新建排序变化 */
  order: string[];
  initialIndex: number;
  /**
   * 遮罩层级（默认 50，与单开时一致）：槽位叠放时由栈给「最近打开 / 刚被点中的那一层」更高的值。
   * 只用到 51 —— 55 以下才不盖住弹窗自己的子对话框（InlineDialog ModalZ.inlineDialog、右键菜单 ModalZ.contextMenu）
   */
  z?: number;
  /** 主页搜索词：打开详情时自动带入查找条，命中处直接高亮（主页命中 → 开详情看到在哪） */
  initialKeyword?: string;
}>();

const emit = defineEmits<{
  (e: "close"): void;
  /** 数据变化（无载荷）：父级只标记数据已变，关闭详情 / 页面重新激活时重拉 */
  (e: "updated"): void;
  /** 安全评级联动一层成功后广播新值，供嵌套的底层弹窗同步 UI */
  (e: "safe-synced", isSafe: boolean): void;
  /** 导航到尚未加载的项：通知父级补齐其所在块（主页按块懒加载） */
  (e: "ensure-index", index: number): void;
}>();

const { showToast } = useToast();
// 嵌套详情槽（页面 provide + `<NestedDetailSlots>` 渲染）：本弹窗只负责「打开/替换槽」，
// 槽位上限与实例重建由栈统一管（槽位模型见 docs/开发经验.md 第 5 节）
const nested = useNestedDetails();
/// 图像选择界面层级：高于当前提示词详情所在层（底层 50 / 嵌套 51+）
const pickerZ = computed(() => nested.promptZ.value + 1);
const { openImageLocation } = useOpenImageLocation();

// 以「顺序快照」定位当前提示词，避免列表重载/重排后数据或位置漂移
const {
  current,
  current1basedIndex,
  current0basedIndex,
  totalCount,
  nav,
  goFirst,
  goLast,
  jumpTo1basedIndex,
  initBy0basedIndex,
} = useDetailSnapshot<PromptCard>(() => props.prompts, toRef(props, "order"));

// 编辑状态
const edit = ref(false);
const title = ref("");
const content = ref("");
const contentTranslate = ref("");
const remark = ref("");
// 标签与关联图像
const tags = ref<{ id: number; name: string }[]>([]);
const relatedImages = ref<RelatedImage[]>([]);
const relatedImagesScrollEl = ref<HTMLElement | null>(null);
const imagesLoading = ref(false);

// 标签走实体级缓存（与图像详情对称）：命中同步显示，未命中再拉一次
async function loadTags() {
  const p = current.value;
  if (!p) {
    tags.value = [];
    return;
  }
  const cached = promptTagsCache.get(p.id);
  tags.value = cached ?? [];
  if (cached) return;
  try {
    tags.value = await promptTagsCache.fetch(p.id);
  } catch {
    tags.value = [];
  }
}

async function loadRelatedImages() {
  const p = current.value;
  // 翻到尚未加载的项（父级正在补块）：清空旧列表，避免短暂显示上一条的图
  if (!p) {
    relatedImages.value = [];
    return;
  }
  // 命中缓存直接渲染：不进 loading，避免切换时闪一下「加载中...」
  const cached = relatedImagesCache.get(p.id);
  if (cached) {
    relatedImages.value = cached;
    prefetchNeighbors();
    return;
  }
  imagesLoading.value = true;
  try {
    relatedImages.value = await relatedImagesCache.fetch(p.id);
    prefetchNeighbors();
  } catch {
    relatedImages.value = [];
  } finally {
    imagesLoading.value = false;
  }
}

/** 预取相邻提示词的关联图像（只补未缓存的），连续翻页时几乎全部命中 */
function prefetchNeighbors() {
  const i = current0basedIndex.value;
  if (i < 0) return;
  for (const idx of [i - 1, i + 1]) {
    const id = props.order[idx];
    if (id && !relatedImagesCache.get(id)) void relatedImagesCache.fetch(id).catch(() => []);
  }
}

/** 关联关系已变化：丢掉缓存再重载，避免读到旧数据 */
async function reloadRelatedImages() {
  const p = current.value;
  if (p) relatedImagesCache.invalidate(p.id);
  await loadRelatedImages();
}

/** 新关联固定追加到末尾；导入后滚到底部即可看到新图。 */
async function scrollRelatedImagesToEnd() {
  await nextTick();
  const el = relatedImagesScrollEl.value;
  if (!el) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollTo({ top: el.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
}

function syncFields() {
  title.value = current.value?.title ?? "";
  content.value = current.value?.content ?? "";
  contentTranslate.value = current.value?.content_translate ?? "";
  remark.value = current.value?.remark ?? "";
}
/// 取消编辑：退出编辑态并**把草稿重置回库内值** —— 否则「取消」只是收起编辑器，草稿会残留到
/// 下次进编辑态（未落盘的改动就弃不掉，如编辑态的「规范化」）
function cancelEdit() {
  edit.value = false;
  syncFields();
}
/// 顶部编辑/取消 toggle：取消时同样恢复字段原值（与图像详情的 toggleEdit 对称）
function toggleEdit() {
  if (edit.value) cancelEdit();
  else edit.value = true;
}

// ---- 详情内查找（Ctrl+F 或主页搜索词联动）：标题/内容/翻译/备注 高亮 + 计数 + 跳转 ----
// 复用 useDetailSearch（与图像详情共用）。注意：必须在下方 open watch（immediate: true）
// 之前初始化——父级 v-if 挂载时 open 已为 true，watch 回调在 setup 阶段同步执行并写入
// searchQuery 等引用，声明在 watch 之后会命中 TDZ（ReferenceError）导致详情打不开。
const rootEl = ref<HTMLElement | null>(null);
// 编辑态字段元素引用：textarea/input 内部无法高亮（浏览器限制），跳转退化为选中命中
const titleEditEl = ref<HTMLInputElement | null>(null);
const contentEditEl = ref<HTMLTextAreaElement | null>(null);
const translateEditEl = ref<HTMLTextAreaElement | null>(null);
const noteEditEl = ref<HTMLTextAreaElement | null>(null);

// 查找作用文本：展示态取 current，编辑态取编辑缓冲（与界面显示的文本一致）
const fieldTexts = computed<Record<string, string>>(() =>
  edit.value
    ? {
        title: title.value,
        content: content.value,
        content_translate: contentTranslate.value,
        remark: remark.value,
      }
    : {
        title: current.value?.title ?? "",
        content: current.value?.content ?? "",
        content_translate: current.value?.content_translate ?? "",
        remark: current.value?.remark ?? "",
      },
);

const {
  searchOpen,
  searchQuery,
  searchInputEl,
  activeMatch,
  fieldSegs,
  matchCount,
  gotoMatch,
  toggleSearch,
  syncFromKeyword,
  resetToFirst,
} = useDetailSearch({
  open: toRef(props, "open"),
  initialKeyword: () => props.initialKeyword?.trim() ?? "",
  getTexts: () => fieldTexts.value,
  getEditEl: (f) =>
    f === "title"
      ? titleEditEl.value
      : f === "content"
        ? contentEditEl.value
        : f === "content_translate"
          ? translateEditEl.value
          : f === "remark"
            ? noteEditEl.value
            : null,
  getContainer: () => rootEl.value,
  // 上层弹窗打开时放行 Ctrl+F（判定见下方 overlayOpen）
  guard: () => !overlayOpen.value,
});

/// 上层叠加层是否打开（嵌套图像详情 / 图像导入 / 确认框 / 相似结果页）：
/// 既用于放行 Ctrl+F，也用于**停用底部胶囊的键盘导航** —— 胶囊的 document 监听不区分层级，
/// 不拦的话 ←/→ 会把本弹窗的条目也一起切走（见 docs/lessons.md 第 22 节）
const overlayOpen = computed(
  () =>
    pickerOpen.value || confirmOpen.value || nested.similar.value !== null || nested.anyOpen.value,
);

watch(
  () => [props.open, props.initialIndex] as const,
  ([open, initIdx]) => {
    if (open) {
      // 以快照中的 id 定位初始提示词（initialIndex 对应进入时的顺序）
      initBy0basedIndex(initIdx, props.prompts[initIdx]?.id);
      edit.value = false;
      syncFields();
      void loadTags();
      loadRelatedImages();
      // 主页搜索词联动：带入查找条并高亮命中
      syncFromKeyword(props.initialKeyword?.trim() ?? "");
    }
  },
  { immediate: true }, // 组件挂载即初次加载（父级 v-if 强制卸载后依赖此初始化）
);
// 顺序快照是全量 id，可能指向尚未加载的块：每次定位后通知父级补齐该项
watch(current0basedIndex, (i) => {
  if (i >= 0) emit("ensure-index", i);
});
watch(
  () => current.value?.id,
  () => {
    closeMaximize();
    cancelEdit();
    void loadTags();
    loadRelatedImages();
    // 切换提示词后重置到第一个命中并滚动定位
    resetToFirst();
  },
);

function close() {
  emit("close");
}

/** 通知主页数据已变（无载荷）：父级只标记数据已变，关闭详情 / 页面重新激活时重拉（与图像详情的 update 对称） */
function notifyUpdated() {
  emit("updated");
}

// 切换收藏/安全（与图像详情共用逻辑，原地更新 current 并通知父级）
const { toggleCurrent } = useItemToggle<PromptCard>({ domain: "prompt", showToast });
function toggleFavorite() {
  const p = current.value;
  if (!p) return;
  toggleCurrent(current, "is_favorite", notifyUpdated);
}
async function toggleSafe() {
  const p = current.value;
  if (!p) return;
  const v = !p.is_safe;
  await toggleCurrent(current, "is_safe", notifyUpdated);
  // 安全评级联动一层：同步到该提示词关联的图像
  try {
    await commands.syncPromptSafeToImages(p.id, v);
    emit("safe-synced", v);
  } catch (e) {
    showToast(`同步关联图像安全评级失败：${e}`, "error");
  }
}

// —— 嵌套槽的信号订阅 ——
// 槽由页面持有（<NestedDetailSlots>），回调链表达不了「谁打开的」，故改为订阅栈的信号：
// 内容变化（编辑 / 换图 / 安全联动）→ **只做本地重拉**（重拉自己的关联图像条），不向上播报。
// 这里的 watcher 订阅的是槽位的 revision 广播，而 revision 只在「内容真的变了」时由槽位播报一次：
// 若在订阅回调里再 notifyUpdated()（→ emit("updated") → 槽位 reportChanged() → revision++），
// 一次保存就会进入自持循环 —— dev 报 Maximum recursive updates、release 直接卡死
// （递归守卫是 dev-only，见 docs/lessons.md 第 31 节）。自身内容真变的播报点在各操作处，不在这里。
watch(
  () => nested.revision.value,
  () => {
    if (!props.open) return;
    void reloadRelatedImages();
  },
);
watch(
  () => nested.safeSynced.value?.at ?? 0,
  () => {
    const v = nested.safeSynced.value;
    if (v && current.value) current.value.is_safe = v.isSafe;
  },
);

async function saveFields() {
  const p = current.value;
  if (!p) return;
  // 编辑校验与后端对齐：标题/内容必填，失败保持编辑态、输入保留
  if (!title.value.trim()) {
    showToast("标题不能为空", "warning");
    return;
  }
  if (!content.value.trim()) {
    showToast("内容不能为空", "warning");
    return;
  }
  // 逐字段脏检查：只把真正变化的字段传给后端，未变化的传 null（后端不写）
  // 注意用 === null 判断，不能用真值判断：清空备注/翻译时传的是 ""，是有意要写的
  const nextTitle = title.value.trim() === (p.title ?? "") ? null : title.value;
  const nextContent = content.value.trim() === (p.content ?? "") ? null : content.value;
  const nextTranslate =
    contentTranslate.value === (p.content_translate ?? "") ? null : contentTranslate.value;
  const nextRemark = remark.value === (p.remark ?? "") ? null : remark.value;
  if (nextTitle === null && nextContent === null && nextTranslate === null && nextRemark === null) {
    edit.value = false;
    showToast("没有改动", "info");
    return;
  }
  // 向量只认内容的规范化形态（空白规则见后端 canonical_text）：
  // 规范化后相同 = 仅排版调整，不影响向量、静默保存；
  // 不同 = 实质修改——仅当当前已索引才需确认（未索引本就无向量可失效，直接保存；取消则留在编辑态）
  if (nextContent !== null && p.has_vec) {
    const [oldCanon, newCanon] = await Promise.all([
      commands.canonicalizePromptText(p.content ?? ""),
      commands.canonicalizePromptText(nextContent),
    ]);
    if (oldCanon !== newCanon) {
      ask(
        "提示词内容已修改了非空白字符，保存后需要在设置页手动增量索引，是否确认保存？",
        { title: "确认保存", confirmText: "保存", warning: true },
        () => persistFields(p.id, nextTitle, nextContent, nextTranslate, nextRemark),
      );
      return;
    }
  }
  await persistFields(p.id, nextTitle, nextContent, nextTranslate, nextRemark);
}

/// 实际落库（实质修改经确认后 / 排版调整直接调用）：成功后用后端返回值更新本地模型。
async function persistFields(
  id: string,
  nextTitle: string | null,
  nextContent: string | null,
  nextTranslate: string | null,
  nextRemark: string | null,
) {
  try {
    // 成对埋点：保存不碰 embedding 服务，卡住只可能是宿主侧（取 db 锁 / 写库）。
    // 真卡住时「保存完成」永不落盘，配合后端 `db 锁等待/持有` 的 WARN 就能点名到具体命令。
    const startedAt = performance.now();
    log.debug("[PromptDetail] 保存开始", {
      id,
      title: nextTitle !== null,
      content: nextContent !== null,
      translate: nextTranslate !== null,
      remark: nextRemark !== null,
    });
    const upd = await commands.updatePromptDetail(
      id,
      nextTitle,
      nextContent,
      nextTranslate,
      nextRemark,
      null,
      null,
    );
    const p = current.value;
    // 用后端返回值更新本地模型，避免未落库的输入值污染 UI
    if (p) {
      p.title = upd.title;
      p.content = upd.content;
      p.content_translate = upd.content_translate;
      p.remark = upd.remark;
      // 实质修改后后端已把 vec 置空：同步索引标志，后续编辑不再弹失效确认
      p.has_vec = upd.has_vec;
    }
    edit.value = false;
    // 内容会显示在图像主页卡片的关联提示词文案里
    markPageStale("images");
    notifyUpdated();
    const cost = Math.round(performance.now() - startedAt);
    log.debug("[PromptDetail] 保存完成", cost, "ms");
    if (cost >= 500) log.warn("[PromptDetail] 保存慢", cost, "ms", id);
    showToast("已保存", "success");
  } catch (e) {
    log.warn("[PromptDetail] 保存失败", String(e));
    showToast(`保存失败：${e}`, "error");
  }
}

// 添加标签：一次只添加一个标签
const { tagInput, addTag, addTagByName, ownedNames } = useTagAdd({
  addTagCommand: (id, name) => commands.addTag("prompt", id, name),
  getItemId: () => current.value?.id,
  tags,
  showToast,
  onAdded: () => {
    const id = current.value?.id;
    if (id) promptTagsCache.invalidate(id);
    notifyUpdated();
  },
});

// 复制字段内容（编辑态取输入框值，展示态取 current 值）
function copyField(text: string, label: string) {
  if (!text) {
    showToast(`${label}为空`, "warning");
    return;
  }
  navigator.clipboard
    .writeText(text)
    .then(() => showToast(`已复制${label}`, "success"))
    .catch(() => showToast("复制失败", "error"));
}
function copyContent() {
  copyField(edit.value ? content.value : (current.value?.content ?? ""), "提示词内容");
}

/// 「规范化」：把内容替换成**向量形态**（空白规则见后端 canonical_text，故仅编辑态提供）。
/// 只改编辑缓冲、不落库 → 天然可弃：点「取消」即回到库内原文，点「保存」才写入。
/// 保存闸门不受影响：规范化前后 canonical 相同 → 静默保存、不弹「需重新索引」确认。
const { normalize: normalizeDraft } = usePromptNormalize(content, {
  appliedMessage: "已按规范化格式填入，保存后生效",
});
async function normalizeContent() {
  if (!edit.value) return;
  await normalizeDraft();
}
function copyTranslate() {
  copyField(edit.value ? contentTranslate.value : (current.value?.content_translate ?? ""), "翻译");
}
async function removeTag(tagId: number) {
  const p = current.value;
  if (!p) return;
  await commands.removeTag("prompt", p.id, tagId);
  tags.value = tags.value.filter((t) => t.id !== tagId);
  promptTagsCache.invalidate(p.id);
  notifyUpdated();
}

// ---- 全屏查看（双击关联图像进入独立查看窗口，对齐 pm） ----
async function openFullscreen(index: number) {
  try {
    await commands.openImageFullscreen({
      items: relatedImages.value.map((img) => ({
        id: img.id,
        src: "",
        name: img.file_name,
        tags: img.tags ?? null,
      })),
      index,
    });
  } catch (e) {
    showToast(`打开全屏查看失败：${e}`, "error");
  }
}

// 右键关联图像：弹出「打开本地保存位置」菜单（按 id 查库定位真实文件）
const ctxMenu = ref<{ x: number; y: number; image: RelatedImage } | null>(null);
function openCtxMenu(e: MouseEvent, img: RelatedImage) {
  ctxMenu.value = { x: e.clientX, y: e.clientY, image: img };
}
function closeCtxMenu() {
  ctxMenu.value = null;
}
async function openSavedLocation() {
  const img = ctxMenu.value?.image;
  closeCtxMenu();
  if (img) await openImageLocation(img.id);
}

// —— 关联图像区域最大化 + 拖拽排序 ——
const imagesMaximized = ref(false);
const maxOrder = ref<RelatedImage[]>([]);
const dragFrom = ref<number | null>(null);
/// 插入位置：目标项索引 + 在其前/后（左右半区决定）
const dragInsert = ref<{ index: number; after: boolean } | null>(null);
const maxRootEl = ref<HTMLElement | null>(null);
let reorderSeq = 0;

/// 最大化期间禁止切换提示词（导航按钮已被遮罩挡住，这里拦住键盘/序号跳转）
function guardedNav(delta: number) {
  if (!imagesMaximized.value) nav(delta);
}
function guardedFirst() {
  if (!imagesMaximized.value) goFirst();
}
function guardedLast() {
  if (!imagesMaximized.value) goLast();
}
function guardedJump(index1based: number) {
  if (!imagesMaximized.value) jumpTo1basedIndex(index1based);
}

/// 换算成「删除源项后」的最终插入下标（用于提示与提交）
const insertIndex = computed(() => {
  if (!dragInsert.value) return null;
  const { index, after } = dragInsert.value;
  let to = after ? index + 1 : index;
  if (dragFrom.value !== null && to > dragFrom.value) to -= 1;
  return to;
});

function resetDrag() {
  dragFrom.value = null;
  dragInsert.value = null;
}

async function openMaximize() {
  const promptId = current.value?.id;
  if (!promptId) return;
  await reloadRelatedImages();
  if (current.value?.id !== promptId) return;
  maxOrder.value = [...relatedImages.value];
  imagesMaximized.value = true;
}
function closeMaximize() {
  imagesMaximized.value = false;
  resetDrag();
}

/// pointer 拖拽（WebView2 下 HTML5 DnD 会显示禁止图标，改用项目一致的 pointer 方案）
function onItemPointerDown(e: PointerEvent, i: number) {
  if (e.button !== 0) return;
  dragFrom.value = i;
  dragInsert.value = { index: i, after: false };
  const move = (ev: PointerEvent) => {
    const root = maxRootEl.value;
    if (!root) return;
    const cards = Array.from(root.querySelectorAll<HTMLElement>("[data-max-index]"));
    if (cards.length === 0) {
      dragInsert.value = null;
      return;
    }
    // 不要求命中卡片：取距离指针最近的卡片，第一列左侧 / 最后一列右侧 / 空白区都能给出位置
    let best = { index: 0, after: false, dist: Number.POSITIVE_INFINITY };
    cards.forEach((card, index) => {
      const rect = card.getBoundingClientRect();
      const cx = Math.max(rect.left, Math.min(ev.clientX, rect.right));
      const cy = Math.max(rect.top, Math.min(ev.clientY, rect.bottom));
      const dist = Math.hypot(ev.clientX - cx, ev.clientY - cy);
      if (dist < best.dist) {
        best = { index, after: ev.clientX > rect.left + rect.width / 2, dist };
      }
    });
    // 拖到最后一张下方/右下大片空白：始终提示插到最后一张右侧
    const lastRect = cards[cards.length - 1].getBoundingClientRect();
    if (best.index === cards.length - 1 && ev.clientY > lastRect.bottom) {
      best.after = true;
    }
    dragInsert.value = { index: best.index, after: best.after };
  };
  const up = () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    const from = dragFrom.value;
    const to = insertIndex.value;
    resetDrag();
    if (from !== null && to !== null) dropImageAt(from, to);
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
}

async function commitImageOrder() {
  const p = current.value;
  if (!p) return;
  const seq = ++reorderSeq;
  const ids = maxOrder.value.map((i) => i.id);
  try {
    await commands.reorderPromptImages(p.id, ids);
    if (seq !== reorderSeq || current.value?.id !== p.id) return;
    relatedImages.value = [...maxOrder.value];
    relatedImagesCache.invalidate(p.id);
    notifyUpdated(); // 首图/顺序变化会影响卡片封面
  } catch (e) {
    if (seq !== reorderSeq || current.value?.id !== p.id) return;
    log.error("[PromptDetail] 关联图像排序保存失败", {
      promptId: p.id,
      submittedIds: ids,
      error: String(e),
    });
    showToast(`排序保存失败：${e}`, "error");
    await reloadRelatedImages();
    maxOrder.value = [...relatedImages.value]; // 回滚到后端最新状态
  }
}

function dropImageAt(from: number, to: number) {
  if (from === to) return;
  const list = [...maxOrder.value];
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  maxOrder.value = list;
  void commitImageOrder();
}

// 设为首图（对齐 pm）：仅非首图显示；调命令改 sort_order，本地移到首位不重拉
const ctxImageIndex = computed(() =>
  ctxMenu.value ? relatedImages.value.findIndex((i) => i.id === ctxMenu.value!.image.id) : -1,
);
async function setAsFirst() {
  const img = ctxMenu.value?.image;
  const p = current.value;
  closeCtxMenu();
  if (!img || !p) return;
  try {
    await commands.setPromptFirstImage(p.id, img.id);
    relatedImages.value = [img, ...relatedImages.value.filter((i) => i.id !== img.id)];
    relatedImagesCache.invalidate(p.id); // 排序已变，缓存作废
    notifyUpdated(); // 列表卡片封面已变化
  } catch (e) {
    showToast(`设为首图失败：${e}`, "error");
  }
}

// —— 搜索相似的图像和提示词（入口：非编辑态内容右上角图标 / 关联图右下角图标）——
// 查询向量取自当前提示词的 content（只算内容）；参数用提示词自己的一套偏好。
// 结果页是**页面级全局单例**（只保留最新一个，由页面渲染，见 useNestedDetails）：这里只提交
// 查询源快照；点结果开的详情由页面转 `openNested`，结果页保留在其下（只显式关闭才收起）
function openSimilarSearch() {
  nested.openSimilar({
    sourceKind: "Prompt",
    sourceId: current.value?.id ?? "",
    hasVec: !!current.value?.has_vec,
    sourceName: current.value?.content,
    sourceTextKind: "content",
  });
}

/// 以某张关联图像为起点检索（缩略图由结果页按 id 自取：这里只有磁盘路径，不能直接当 `<img src>`）
function openSimilarFromImage(img: RelatedImage) {
  nested.openSimilar({
    sourceKind: "Image",
    sourceId: img.id,
    hasVec: img.has_vec,
    sourceName: img.file_name,
    sourceTextKind: "name",
  });
}

async function removeImage(img: RelatedImage) {
  const p = current.value;
  if (!p) return;
  await commands.removeImageFromPrompt(p.id, img.id);
  relatedImages.value = relatedImages.value.filter((i) => i.id !== img.id);
  // 本地已同步，只需丢弃缓存，不必重读
  relatedImagesCache.invalidate(p.id);
  // 关联关系变化影响图像主页卡片的关联提示词文案
  markPageStale("images");
  notifyUpdated();
  showToast("已移除关联图像", "success");
}

// 通用删除确认：标签/图像移除均需确认
const {
  confirmOpen,
  confirmTitle,
  confirmMessage,
  confirmText: deleteConfirmText,
  confirmDanger,
  confirmWarning,
  ask,
  cancelConfirm,
  confirmAction,
} = useConfirm();
function requestRemoveTag(t: { id: number; name: string }) {
  ask(`确定从当前提示词移除标签「${t.name}」？`, { danger: true, confirmText: "移除" }, () =>
    removeTag(t.id),
  );
}
function requestRemoveImage(img: RelatedImage) {
  ask(
    `确定移除图像「${img.file_name}」与该提示词的关联？`,
    { danger: true, confirmText: "移除" },
    () => removeImage(img),
  );
}

function imgUrl(img: RelatedImage) {
  // 空串（尚未生成缩略图）由 absolutePathToAssetUrl 统一兜底为空串
  return absolutePathToAssetUrl(img.src);
}

// 查看关联图像详情：交给页面的「嵌套图像槽」（每类至多一个，换内容即换实例，
// 详情快照因此永远对得上内容；历史坑见 docs/lessons.md 第 25 节）
function viewImage(img: RelatedImage) {
  void nested.openNested("image", img.id);
}

// 从外界直接导入图像并关联到当前提示词
interface ImportBatchResult {
  results: { is_duplicate: boolean }[];
  errors: { path: string; message: string }[];
}
const importLoading = ref(false);
async function importFromExternal() {
  const p = current.value;
  if (!p) return;
  const paths = await commands.selectImages();
  if (paths.length === 0) return;
  importLoading.value = true;
  try {
    const res = await commands.addImagesToPrompt(p.id, paths);
    await reloadRelatedImages();
    await scrollRelatedImagesToEnd();
    notifyUpdated();
    if (res.errors.length > 0) {
      showToast(`导入 ${res.results.length} 张，失败 ${res.errors.length} 张`, "warning");
    } else {
      showToast(`已导入并关联 ${res.results.length} 张图像`, "success");
    }
  } catch {
    showToast("导入失败", "error");
  } finally {
    importLoading.value = false;
  }
}

// 从图像选择界面导入
const pickerOpen = ref(false);
function importFromPicker() {
  if (!current.value) return;
  pickerOpen.value = true;
}
async function onPickerImported() {
  pickerOpen.value = false;
  await reloadRelatedImages();
  await scrollRelatedImagesToEnd();
  notifyUpdated();
  showToast("已关联所选图像", "success");
}
</script>

<template>
  <Teleport to="body">
    <!-- 详情弹窗：只保留右上 ✕ 关闭，点遮罩不关闭（防误触丢失浏览位置） -->
    <div
      v-if="open"
      data-navigation-dismiss
      class="fixed inset-0 flex items-center justify-center bg-black/40"
      :style="{ zIndex: props.z ?? ModalZ.baseModal }"
      role="dialog"
      aria-modal="true"
      aria-label="提示词详情"
    >
      <!-- 详情内查找条：悬浮在详情弹窗上方（弹窗外部、视口顶部居中），完全不遮挡内容。
           主页搜索命中打开详情时自动带入关键词并高亮 -->
      <div
        v-if="searchOpen"
        class="absolute left-1/2 top-2 z-10 flex w-[min(28rem,90%)] -translate-x-1/2 items-center gap-2 rounded-lg border border-gray-600 bg-gray-800/80 px-3 py-2 shadow-lg backdrop-blur-sm"
      >
        <input
          ref="searchInputEl"
          v-model="searchQuery"
          type="text"
          placeholder="查找（标题/内容/翻译/备注）"
          class="min-w-0 flex-1 rounded border px-2 py-1 text-sm border-gray-600 bg-gray-800 text-gray-200"
          @keydown.enter.prevent="gotoMatch($event.shiftKey ? -1 : 1)"
          @keydown.esc="toggleSearch"
        />
        <span class="whitespace-nowrap text-xs text-gray-400">
          {{ matchCount ? `${activeMatch + 1}/${matchCount}` : "无命中" }}
        </span>
        <button
          type="button"
          class="rounded px-1.5 py-0.5 text-xs text-gray-400 hover:bg-gray-700"
          title="上一个 (Shift+Enter)"
          @click="gotoMatch(-1)"
        >
          ↑
        </button>
        <button
          type="button"
          class="rounded px-1.5 py-0.5 text-xs text-gray-400 hover:bg-gray-700"
          title="下一个 (Enter)"
          @click="gotoMatch(1)"
        >
          ↓
        </button>
        <button
          type="button"
          class="rounded px-1.5 py-0.5 text-xs text-gray-400 hover:bg-gray-700"
          title="关闭查找"
          @click="toggleSearch"
        >
          ✕
        </button>
      </div>

      <div
        ref="rootEl"
        class="relative grid h-[85vh] w-[90vw] max-w-[calc(100vw-80px)] max-h-[calc(100vh-80px)] grid-cols-2 overflow-hidden rounded-lg border shadow-sm border-gray-700 bg-gray-800"
      >
        <!-- 左栏：关联图像 -->
        <div class="flex min-w-0 flex-col overflow-hidden border-r border-gray-700 bg-gray-900/40">
          <div class="flex items-center justify-between border-b px-4 py-3 border-gray-700">
            <label class="text-xs font-medium uppercase tracking-wide text-gray-500">
              关联图像（{{ relatedImages.length }}）
            </label>
            <div class="flex items-center gap-2">
              <span v-if="imagesLoading" class="text-xs text-gray-400">加载中...</span>
              <button
                type="button"
                class="rounded px-1.5 py-0.5 text-xs text-gray-400 transition-colors hover:bg-gray-700 hover:text-gray-200"
                title="关联图像区域最大化（可拖拽排序）"
                aria-label="关联图像区域最大化"
                @click="openMaximize"
              >
                ⤢
              </button>
            </div>
          </div>
          <div
            ref="relatedImagesScrollEl"
            role="region"
            aria-label="关联图像列表"
            class="flex-1 overflow-auto p-4"
          >
            <div
              v-if="relatedImages.length === 0 && !imagesLoading"
              class="rounded-lg border border-dashed p-8 text-center text-sm text-gray-500 border-gray-600"
            >
              暂无关联图像
            </div>
            <ul
              v-else
              :class="relatedImages.length === 1 ? 'flex h-full' : 'grid grid-cols-2 gap-2'"
            >
              <li
                v-for="(img, index) in relatedImages"
                :key="img.id"
                class="group relative flex items-center justify-center overflow-hidden rounded-lg border border-gray-700"
                :class="relatedImages.length === 1 ? 'flex-1' : ''"
                @dblclick.stop="openFullscreen(index)"
                @contextmenu.prevent="openCtxMenu($event, img)"
              >
                <img
                  v-if="imgUrl(img)"
                  :src="imgUrl(img)"
                  :alt="img.file_name"
                  :title="img.file_name"
                  decoding="async"
                  :class="relatedImages.length === 1 ? 'h-full w-full' : 'aspect-square w-full'"
                  class="object-contain"
                />
                <div
                  v-else
                  :class="
                    relatedImages.length === 1 ? 'flex h-full w-full' : 'flex aspect-square w-full'
                  "
                  class="items-center justify-center text-xs text-gray-400 bg-gray-900"
                >
                  无图像
                </div>
                <div
                  v-if="img.tags.length"
                  class="absolute bottom-0.5 left-0.5 flex max-w-[calc(100%-0.75rem)] flex-wrap gap-1"
                >
                  <TagChip v-for="t in img.tags" :key="t" size="sm">
                    {{ t }}
                  </TagChip>
                </div>
                <button
                  type="button"
                  class="absolute left-0.5 top-0.5 hidden h-5 w-5 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/70 group-hover:flex"
                  title="查看图像详情"
                  @click.stop="viewImage(img)"
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    aria-hidden="true"
                  >
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                </button>
                <button
                  type="button"
                  class="absolute right-0.5 top-0.5 hidden h-5 w-5 items-center justify-center rounded-full bg-black/40 text-xs text-white hover:bg-red-600/80 group-hover:flex"
                  title="移除关联"
                  @click.stop="requestRemoveImage(img)"
                >
                  ✕
                </button>
                <!-- 相似检索：hover 卡片才显示（与图像详情大图同一手法）。
                     用 opacity 而不是同卡片另两个按钮的 hidden：保住 tab 序，键盘 Tab 到时显形；
                     pointer-events 门控让不可见时点不中，hover 卡片后才可点 -->
                <button
                  type="button"
                  class="pointer-events-none absolute bottom-1 right-1 z-[2] flex h-6 w-6 items-center justify-center rounded bg-black/60 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:opacity-100"
                  :class="
                    img.has_vec
                      ? 'text-gray-200 hover:bg-black/80'
                      : 'cursor-not-allowed text-gray-500'
                  "
                  :title="
                    img.has_vec
                      ? `以图像 ${img.file_name} 搜索相似项`
                      : '未建立向量，请在设置页增量索引后检索'
                  "
                  :aria-label="`以图像 ${img.file_name} 搜索相似项`"
                  :aria-disabled="img.has_vec ? 'false' : 'true'"
                  @click.stop="openSimilarFromImage(img)"
                >
                  <SimilarityIcon class="h-4 w-4" />
                </button>
              </li>
            </ul>
          </div>

          <!-- 导入区：从外界导入 / 从图像选择界面导入（左右布局，压缩高度以保留关联图像区域） -->
          <div class="grid grid-cols-2 gap-2 border-t px-4 py-2.5 border-gray-700">
            <button
              type="button"
              class="rounded-lg border px-2 py-2 text-sm font-medium transition-colors hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50 border-blue-800 bg-blue-900/30 text-blue-300"
              :disabled="importLoading"
              @click="importFromExternal"
            >
              {{ importLoading ? "导入中…" : "从外界导入图像" }}
            </button>
            <button
              type="button"
              class="rounded-lg border px-2 py-2 text-sm font-medium transition-colors hover:bg-blue-100 border-blue-800 bg-blue-900/30 text-blue-300"
              @click="importFromPicker"
            >
              从图像选择界面导入
            </button>
          </div>
        </div>

        <!-- 右栏：提示词 -->
        <div class="relative flex min-w-0 flex-col overflow-hidden">
          <!-- 顶部操作栏：查找 / 收藏 / 安全 / 编辑 / 关闭，五组两端对齐、间隔均分 -->
          <div class="flex items-center justify-between border-b px-4 py-3 border-gray-700">
            <div class="flex items-center">
              <button
                type="button"
                class="flex h-7 w-7 items-center justify-center rounded transition-colors text-gray-400 hover:bg-gray-700"
                :class="searchOpen ? 'bg-gray-700 text-gray-200' : ''"
                title="查找 (Ctrl+F)"
                @click="toggleSearch"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  class="h-4 w-4"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="M21 21l-4.35-4.35" />
                </svg>
              </button>
            </div>
            <div class="flex items-center">
              <button
                type="button"
                class="flex h-7 w-7 items-center justify-center rounded-full border transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
                :class="
                  current?.is_favorite
                    ? 'border-transparent bg-gradient-to-br from-amber-500 to-amber-400 text-white'
                    : 'hover:border-amber-300 hover:text-amber-600 border-gray-600 bg-gray-800 text-gray-400'
                "
                aria-label="收藏"
                :aria-pressed="!!current?.is_favorite"
                :title="current?.is_favorite ? '取消收藏' : '收藏'"
                @click="toggleFavorite"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" class="h-4 w-4" aria-hidden="true">
                  <path
                    d="M12 2l2.9 6.26 6.86.78-5.1 4.66 1.36 6.77L12 17.27l-6.02 3.2 1.36-6.77-5.1-4.66 6.86-.78L12 2z"
                  />
                </svg>
              </button>
            </div>
            <div class="flex items-center">
              <label
                class="safe-toggle relative inline-block h-6 w-11"
                :title="current?.is_safe ? '安全' : '敏感'"
              >
                <input
                  type="checkbox"
                  aria-label="安全评级"
                  class="h-0 w-0 opacity-0"
                  :checked="current?.is_safe"
                  @change="toggleSafe"
                />
                <span
                  class="absolute inset-0 cursor-pointer rounded-full transition-colors duration-300"
                  :class="current?.is_safe ? 'bg-green-500' : 'bg-red-500'"
                ></span>
                <span
                  class="absolute bottom-[3px] left-[3px] h-[18px] w-[18px] rounded-full bg-white transition-transform duration-300"
                  :class="current?.is_safe ? 'translate-x-5' : ''"
                ></span>
              </label>
            </div>
            <div class="flex items-center">
              <button
                type="button"
                class="rounded border px-2 py-1 text-xs border-gray-600 text-gray-300 hover:bg-gray-700"
                :class="edit ? 'font-medium text-gray-200' : ''"
                :aria-pressed="edit"
                :title="edit ? '取消编辑' : '编辑'"
                @click="toggleEdit"
              >
                {{ edit ? "取消" : "编辑" }}
              </button>
            </div>
            <div class="flex items-center">
              <button
                type="button"
                class="rounded px-2 py-1 text-gray-400 hover:bg-gray-700"
                title="关闭"
                @click="close"
              >
                ✕
              </button>
            </div>
          </div>

          <!-- 字段表单 -->
          <div class="flex-1 overflow-auto px-4 py-4">
            <!-- 标题 -->
            <div class="mb-4">
              <label class="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500"
                >标题</label
              >
              <input
                v-if="edit"
                ref="titleEditEl"
                v-model="title"
                aria-label="标题"
                class="w-full rounded-lg border px-3 py-2 text-[length:var(--fs-detail)] border-gray-600 bg-gray-800 text-gray-200"
                @keydown.enter.prevent="saveFields"
              />
              <div v-else class="break-all text-[length:var(--fs-detail)] text-gray-200">
                <HighlightText :segments="fieldSegs.title" :active-index="activeMatch" />
              </div>
            </div>

            <!-- 内容 -->
            <div class="mb-4">
              <div class="mb-1 flex items-center justify-between">
                <label class="text-xs font-medium uppercase tracking-wide text-gray-500"
                  >提示词内容</label
                >
                <div class="flex items-center gap-1">
                  <!-- 规范化只在编辑态出现：它改的是编辑缓冲（未落库），非编辑态没有可规范化的草稿 -->
                  <button
                    v-if="edit"
                    type="button"
                    class="rounded px-2 py-0.5 text-xs transition-colors text-gray-400 hover:bg-gray-700"
                    @click="normalizeContent"
                  >
                    规范化
                  </button>
                  <button
                    v-if="!edit"
                    type="button"
                    class="flex h-6 w-6 items-center justify-center rounded transition-colors"
                    :class="
                      current?.has_vec
                        ? 'text-gray-400 hover:bg-gray-700 hover:text-gray-200'
                        : 'cursor-not-allowed text-gray-600'
                    "
                    :title="
                      current?.has_vec
                        ? '以提示词内容搜索相似项'
                        : '未建立向量，请在设置页增量索引后检索'
                    "
                    aria-label="以提示词内容搜索相似项"
                    :aria-disabled="current?.has_vec ? 'false' : 'true'"
                    @click="openSimilarSearch"
                  >
                    <SimilarityIcon class="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    class="rounded px-2 py-0.5 text-xs transition-colors text-gray-400 hover:bg-gray-700"
                    @click="copyContent"
                  >
                    复制
                  </button>
                </div>
              </div>
              <textarea
                v-if="edit"
                ref="contentEditEl"
                v-model="content"
                aria-label="提示词内容"
                rows="1"
                class="textarea-autogrow max-h-[16lh] min-h-[calc(1lh_+_1rem)] w-full rounded-lg border px-3 py-2 text-[length:var(--fs-detail)] border-gray-600 bg-gray-800 text-gray-200"
              ></textarea>
              <div
                v-else
                class="whitespace-pre-wrap text-[length:var(--fs-detail)] leading-relaxed text-gray-200"
              >
                <HighlightText :segments="fieldSegs.content" :active-index="activeMatch" />
              </div>
            </div>

            <!-- 翻译 -->
            <div class="mb-4">
              <div class="mb-1 flex items-center justify-between">
                <label class="text-xs font-medium uppercase tracking-wide text-gray-500"
                  >翻译</label
                >
                <button
                  type="button"
                  class="rounded px-2 py-0.5 text-xs transition-colors text-gray-400 hover:bg-gray-700"
                  @click="copyTranslate"
                >
                  复制
                </button>
              </div>
              <textarea
                v-if="edit"
                ref="translateEditEl"
                v-model="contentTranslate"
                rows="1"
                class="textarea-autogrow max-h-[16lh] min-h-[calc(1lh_+_1rem)] w-full rounded-lg border px-3 py-2 text-[length:var(--fs-detail)] border-gray-600 bg-gray-800 text-gray-200"
              ></textarea>
              <div v-else class="whitespace-pre-wrap text-[length:var(--fs-detail)] text-gray-200">
                <HighlightText
                  :segments="fieldSegs.content_translate"
                  :active-index="activeMatch"
                />
              </div>
            </div>

            <!-- 备注 -->
            <div class="mb-4">
              <label class="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500"
                >备注</label
              >
              <textarea
                v-if="edit"
                ref="noteEditEl"
                v-model="remark"
                rows="1"
                class="textarea-autogrow max-h-[16lh] min-h-[calc(1lh_+_1rem)] w-full rounded-lg border px-3 py-2 text-[length:var(--fs-detail)] border-gray-600 bg-gray-800 text-gray-200"
                placeholder="输入备注..."
              ></textarea>
              <div v-else class="whitespace-pre-wrap text-[length:var(--fs-detail)] text-gray-200">
                <HighlightText :segments="fieldSegs.remark" :active-index="activeMatch" />
              </div>
            </div>

            <!-- 标签 -->
            <div class="mb-4">
              <label class="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500"
                >提示词标签</label
              >
              <div v-if="tags.length" class="mb-1 flex flex-wrap gap-1">
                <TagChip v-for="t in tags" :key="t.id" removable @remove="requestRemoveTag(t)">
                  {{ t.name }}
                </TagChip>
              </div>
              <div v-else class="mb-1 text-sm text-gray-500">暂无标签</div>
              <div class="flex gap-1">
                <TagAutocompleteInput
                  v-model="tagInput"
                  :candidates="tagCandidates"
                  input-class="min-w-0 flex-1 rounded border px-2 py-1 text-sm border-gray-600 bg-gray-800 text-gray-200"
                  placeholder="回车添加单个标签"
                  @focus="ensureTagCandidates"
                  @select="addTag"
                  @submit="addTag"
                />
                <button
                  type="button"
                  class="rounded border px-2 py-1 text-sm border-gray-600 text-gray-200 hover:bg-gray-700"
                  @click="addTag"
                >
                  添加
                </button>
              </div>
              <QuickTagChips domain="prompt" :owned-names="ownedNames" @add="addTagByName" />
            </div>
          </div>

          <!-- 编辑态悬浮按钮组：脱离文档流，不占/不遮挡编辑区域，仅按钮本身 -->
          <div
            v-if="edit"
            class="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2"
          >
            <button
              type="button"
              class="rounded-lg border px-4 py-2 text-sm shadow-lg transition-colors border-gray-600 bg-gray-800 text-gray-200 hover:bg-gray-700"
              @click="cancelEdit"
            >
              取消
            </button>
            <button
              type="button"
              class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-lg transition-colors hover:bg-blue-500"
              @click="saveFields"
            >
              保存
            </button>
          </div>
        </div>

        <!-- 导航 + 索引：页面底部居中，与图像详情共用组件 -->
        <div class="absolute bottom-3 left-1/2 z-10 -translate-x-1/2">
          <NavAndIndex
            :current1based-index="current1basedIndex"
            :total-count="totalCount"
            :disabled="overlayOpen || imagesMaximized"
            @first="guardedFirst"
            @prev="guardedNav(-1)"
            @next="guardedNav(1)"
            @last="guardedLast"
            @jump="guardedJump"
          />
        </div>
      </div>
    </div>
  </Teleport>

  <!-- 嵌套的图像详情由页面统一渲染（<NestedDetailSlots>：图像 / 提示词各至多一个槽，
       换内容即换实例；槽位模型见 docs/开发经验.md 第 5 节） -->

  <!-- 图像选择界面 -->
  <ImagePickerModal
    v-if="pickerOpen"
    :open="pickerOpen"
    :prompt-id="current?.id ?? ''"
    :z-index="pickerZ"
    @close="pickerOpen = false"
    @imported="onPickerImported"
  />

  <!-- 删除/移除确认 -->
  <ConfirmDialog
    :open="confirmOpen"
    :title="confirmTitle"
    :message="confirmMessage"
    :confirm-text="deleteConfirmText"
    :danger="confirmDanger"
    :warning="confirmWarning"
    @confirm="confirmAction"
    @cancel="cancelConfirm"
  />

  <!-- 相似结果页（左图像 / 右提示词）由页面统一渲染：它是页面级全局单例（只保留最新一个），
       渲染在页面顶层，宿主详情关掉也不影响它；槽位模型见 docs/开发经验.md 第 5 节 -->

  <!-- 关联图像区域最大化：拖拽排序（z=56，夹在详情与详情内的子弹窗之间） -->
  <div
    v-if="imagesMaximized"
    ref="maxRootEl"
    role="dialog"
    aria-modal="true"
    aria-label="关联图像区域最大化"
    class="fixed inset-0 z-[56] flex flex-col bg-black/85 p-6"
  >
    <div class="mb-3 grid grid-cols-3 items-center text-gray-100">
      <span class="justify-self-start text-sm font-medium">
        关联图像区域最大化（{{ maxOrder.length }}）
      </span>
      <span v-if="insertIndex !== null" class="justify-self-center text-xs text-blue-300">
        松手插入到第 {{ insertIndex + 1 }} 位
      </span>
      <span v-else class="justify-self-center text-xs text-gray-400">拖拽缩略图调整顺序</span>
      <button
        type="button"
        class="justify-self-end rounded border border-gray-600 px-3 py-1 text-sm text-gray-200 transition-colors hover:bg-gray-700"
        @click="closeMaximize"
      >
        完成
      </button>
    </div>
    <div
      v-if="maxOrder.length === 0"
      class="flex flex-1 items-center justify-center text-sm text-gray-500"
    >
      暂无关联图像
    </div>
    <div v-else role="list" class="grid flex-1 auto-rows-min grid-cols-4 gap-3 overflow-y-auto">
      <div
        v-for="(img, i) in maxOrder"
        :key="img.id"
        :data-max-index="i"
        role="listitem"
        :aria-label="`第 ${i + 1} 张关联图像`"
        class="relative rounded-lg border border-gray-700 p-1"
        :class="[
          dragFrom === i ? 'cursor-grabbing opacity-40' : 'cursor-grab',
          dragInsert?.index === i ? (dragInsert.after ? 'insert-after' : 'insert-before') : '',
        ]"
        @pointerdown="onItemPointerDown($event, i)"
        @dblclick.stop="openFullscreen(i)"
        @contextmenu.prevent="openCtxMenu($event, img)"
      >
        <img
          v-if="imgUrl(img)"
          :src="imgUrl(img)"
          :alt="img.file_name"
          draggable="false"
          decoding="async"
          class="h-40 w-full rounded object-contain"
        />
        <div v-else class="flex h-40 w-full items-center justify-center text-xs text-gray-400">
          无图像
        </div>
        <span class="absolute left-2 top-2 rounded bg-black/70 px-1.5 text-xs text-white">
          {{ i + 1 }}
        </span>
      </div>
    </div>
  </div>

  <!-- 右键菜单：设为首图（对齐 pm，首图不显示）/ 打开本地保存位置 -->
  <ContextMenu :open="!!ctxMenu" :x="ctxMenu?.x ?? 0" :y="ctxMenu?.y ?? 0" @close="closeCtxMenu">
    <button
      v-if="ctxImageIndex > 0"
      type="button"
      class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-200 hover:bg-gray-700"
      @click="setAsFirst"
    >
      设为首图
    </button>
    <button
      type="button"
      class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-200 hover:bg-gray-700"
      @click="openSavedLocation"
    >
      打开本地保存位置
    </button>
  </ContextMenu>
</template>

<style scoped>
/* 拖拽插入线：卡片内侧 4px 内阴影（外侧负偏移会被滚动容器裁剪，首/末列尤其明显） */
.insert-before {
  box-shadow: inset 4px 0 0 0 #3b82f6;
}
.insert-after {
  box-shadow: inset -4px 0 0 0 #3b82f6;
}

.safe-toggle:has(input:focus-visible) > span:first-of-type {
  outline: 2px solid #60a5fa;
  outline-offset: 2px;
}
</style>
