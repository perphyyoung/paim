<script setup lang="ts">
// 图像选择界面：从已有图像中多选并关联到指定提示词。供提示词详情「从图像选择界面导入」使用。
import { computed, onMounted, ref, watch } from "vue";
import { relativePathToAssetUrl } from "@/utils/assetUrl";
import { commands, type ImageCard } from "@/bindings";
import { toTimestamp } from "@/utils/date";
import { markPageStale } from "@/utils/crossPageCache";
import { ModalZ } from "@/utils/modalZ";
import { useToast } from "@/components/useToast";
import ScoreBadge from "@/features/similarity/ScoreBadge.vue";
import type { ResultRow } from "@/features/similarity/rows";
import { useThumbnailSelfHeal } from "@/features/image/useThumbnailSelfHeal";
import { applyThumbFix } from "@/utils/thumbFix";
import EntityPickerModal from "@/features/picker/EntityPickerModal.vue";
import { usePickerQuery } from "@/features/picker/usePickerQuery";
import type { PickerSortOption, PickerTab, PickerView } from "@/features/picker/types";

const props = withDefaults(
  defineProps<{
    open: boolean;
    promptId: string;
    /** 遮罩层级：默认最底层弹窗；嵌套详情里由调用方按当前层 +1 传入 */
    zIndex?: number;
  }>(),
  { zIndex: ModalZ.baseModal },
);

const emit = defineEmits<{
  (e: "close"): void;
  (e: "imported"): void;
}>();

const images = ref<ImageCard[]>([]);
const total = ref(0);
const thumbs = ref<Record<string, string>>({});
const dataDir = ref("");
const loading = ref(false);
const selectedIds = ref<Set<string>>(new Set());

/// 列表多取一些再排除已关联，保证排除后仍能凑满展示上限
const PICKER_FETCH_LIMIT = 500;

const SORT_OPTIONS: PickerSortOption[] = [
  { value: "updatedAt", label: "更新时间" },
  { value: "createdAt", label: "导入时间" },
  { value: "fileName", label: "文件名" },
  { value: "fileSize", label: "文件大小" },
  { value: "width", label: "宽度" },
  { value: "height", label: "高度" },
];

const TABS: PickerTab[] = [
  {
    key: "image",
    label: "图像",
    layout: "tiles",
    searchPlaceholder: "搜索文件名/备注/标签",
    sortOptions: SORT_OPTIONS,
  },
];

const { showToast } = useToast();

const queryApi = usePickerQuery({
  onChange: () => void loadImages(),
  onFilterChange: () => {
    selectedIds.value = new Set();
    pickerSort.value = "default";
    similarityRows.value = [];
  },
});

// —— 相似度排序：用提示词 / 首图的 vec 与候选图像 vec 的余弦 ——
type PickerSort = "default" | "prompt" | "firstImage";
const pickerSort = ref<PickerSort>("default");
const activeTab = ref("image");
const sortLoading = ref(false);
const sortAvailability = ref({ prompt: false, first_image: false });
const similarityRows = ref<ResultRow<ImageCard>[]>([]);
/// 被排除的「当前提示词已关联」数量（底部文案）
const excludedCount = ref(0);
/// 相似度模式下候选中向量不可用的数量
const vecUnavailable = ref(0);

const similarityById = computed(
  () => new Map(similarityRows.value.map((r) => [r.card.id, r.score])),
);

const sortedImages = computed(() => {
  let arr = [...images.value];
  let cmp: (a: ImageCard, b: ImageCard) => number;
  switch (queryApi.sortBy.value) {
    case "createdAt":
      cmp = (a, b) => toTimestamp(a.created_at) - toTimestamp(b.created_at);
      break;
    case "fileName":
      cmp = (a, b) => a.file_name.localeCompare(b.file_name);
      break;
    case "fileSize":
      cmp = (a, b) => a.file_size - b.file_size;
      break;
    case "width":
      cmp = (a, b) => (a.width ?? 0) - (b.width ?? 0);
      break;
    case "height":
      cmp = (a, b) => (a.height ?? 0) - (b.height ?? 0);
      break;
    default:
      cmp = (a, b) => toTimestamp(a.updated_at) - toTimestamp(b.updated_at);
  }
  arr.sort(cmp);
  return queryApi.desc.value ? arr.reverse() : arr;
});

const displayImages = computed(() =>
  pickerSort.value === "default" ? sortedImages.value : similarityRows.value.map((r) => r.card),
);

/// 缩略图懒自愈：缺缩略图的卡片（含相似度结果）按可见项批量校验并回填
const pickerVisibleIds = computed(() => displayImages.value.map((img) => img.id));
const { scheduleCheck: scheduleThumbCheck } = useThumbnailSelfHeal(pickerVisibleIds, (fixed) => {
  thumbs.value = applyThumbFix(dataDir.value, thumbs.value, fixed);
});

async function loadSortAvailability() {
  try {
    sortAvailability.value = await commands.getPickerSortAvailability(props.promptId);
  } catch {
    sortAvailability.value = { prompt: false, first_image: false };
  }
}

/// 相似度结果缓存：key = promptId + mode（启用后不再受搜索/标签影响）
const sortCache = new Map<string, ResultRow<ImageCard>[]>();

async function togglePickerSort(mode: "prompt" | "firstImage") {
  // 切换排序视图：直接清空选中，避免出现「已选但不在列表」的项
  selectedIds.value = new Set();
  if (pickerSort.value === mode) {
    pickerSort.value = "default";
    similarityRows.value = [];
    return;
  }
  pickerSort.value = mode;
  const key = `${props.promptId}:${mode}`;
  const cached = sortCache.get(key);
  if (cached) {
    similarityRows.value = cached;
    scheduleThumbCheck();
    return;
  }
  sortLoading.value = true;
  try {
    const res = await commands.listPickerImagesBySimilarity(
      props.promptId,
      mode === "prompt" ? "Prompt" : "FirstImage",
    );
    excludedCount.value = res.excluded;
    vecUnavailable.value = res.vec_unavailable;
    const mapped = res.items.map((r) => ({ card: r.image, score: r.similarity ?? 0 }));
    sortCache.set(key, mapped);
    similarityRows.value = mapped;
    scheduleThumbCheck();
  } catch (e) {
    pickerSort.value = "default";
    similarityRows.value = [];
    showToast(`相似度排序失败：${e}`, "error");
  } finally {
    sortLoading.value = false;
  }
}

// 信息栏文案与 pm 图像选择器对齐（有筛选/无筛选两态）；「已选」为 paim 多选导入特有，保留在后
const infoText = computed(() => {
  const isSimilarity = pickerSort.value !== "default";
  // 相似度模式按返回结果重新统计，不复用默认列表的 total/条数
  const shown = isSimilarity ? displayImages.value.length : images.value.length;
  const hasFilter = !!queryApi.keyword.value.trim() || !!queryApi.tag.value;
  const base = isSimilarity
    ? `相似图像 ${shown} 张`
    : hasFilter
      ? `找到 ${total.value} 张匹配图像，显示前 ${shown} 张`
      : `共 ${total.value} 张图像，显示上限 ${shown} 张`;
  const excluded =
    excludedCount.value > 0 ? ` · 已排除当前提示词已关联的 ${excludedCount.value} 张` : "";
  const unavailable =
    isSimilarity && vecUnavailable.value > 0
      ? ` · 有 ${vecUnavailable.value} 张图像的向量不可用，可在「相似度设置」处理`
      : "";
  return `${base} · 已选 ${selectedIds.value.size} 张${excluded}${unavailable}`;
});

const emptyText = computed(() =>
  excludedCount.value > 0 &&
  (pickerSort.value !== "default" || (!queryApi.keyword.value.trim() && !queryApi.tag.value))
    ? "当前提示词已关联全部图像"
    : "没有找到图像",
);

/// 缩略图 URL：优先前端映射（自愈回写 / cache-buster），未命中回退到行内 path
function thumbUrl(img: ImageCard): string {
  return (
    thumbs.value[img.id] ??
    (dataDir.value && img.thumbnail_path
      ? relativePathToAssetUrl(dataDir.value, img.thumbnail_path)
      : "")
  );
}

const views = computed<PickerView[]>(() =>
  displayImages.value.map((img) => ({
    id: img.id,
    ariaLabel: `选择图像 ${img.file_name}`,
    fileName: img.file_name,
    thumbUrl: thumbUrl(img),
    thumbAlt: img.file_name,
  })),
);

function toggleSelect(key: string) {
  const s = new Set(selectedIds.value);
  if (s.has(key)) s.delete(key);
  else s.add(key);
  selectedIds.value = s;
}

async function loadImages() {
  loading.value = true;
  try {
    // 列表与数据目录并行取；缩略图 URL 由行内 thumbnail_path 本地拼，不再逐图 IPC
    const [page, dir] = await Promise.all([
      commands.listImages(
        PICKER_FETCH_LIMIT,
        queryApi.keyword.value.trim() || null,
        queryApi.tag.value,
        props.promptId,
      ),
      commands.getDataDir(),
    ]);
    dataDir.value = dir;
    images.value = page.items;
    total.value = page.total;
    excludedCount.value = page.excluded;
    vecUnavailable.value = 0;
    const map: Record<string, string> = {};
    for (const img of page.items) {
      if (img.thumbnail_path) map[img.id] = relativePathToAssetUrl(dir, img.thumbnail_path);
    }
    thumbs.value = map;
    scheduleThumbCheck();
  } catch {
    images.value = [];
  } finally {
    loading.value = false;
  }
}

async function loadTags() {
  try {
    const data = await commands.getTagData("image");
    queryApi.tags.value = (data.tags ?? []).map((t) => t.name);
  } catch {
    queryApi.tags.value = [];
  }
}

onMounted(() => {
  if (props.open) {
    void loadImages();
    void loadTags();
    void loadSortAvailability();
  }
});

async function confirm() {
  const ids = Array.from(selectedIds.value);
  if (ids.length === 0) return;
  try {
    await commands.relateImagesToPrompt(props.promptId, ids);
    // 关联后图像主页卡片的关联提示词文案已变化
    markPageStale("images");
    emit("imported");
  } catch {
    /* 由父级统一 toast */
  }
}

function close() {
  emit("close");
}
</script>

<template>
  <EntityPickerModal
    :open="open"
    title="图像选择界面"
    :tabs="TABS"
    :active-tab="activeTab"
    :views="views"
    :selected-keys="selectedIds"
    :loading="loading"
    :empty-text="emptyText"
    :info-text="infoText"
    confirm-label="导入"
    :confirm-disabled="selectedIds.size === 0"
    :keyword="queryApi.keyword.value"
    :tag="queryApi.tag.value"
    :tags="queryApi.tags.value"
    :sort-by="queryApi.sortBy.value"
    :desc="queryApi.desc.value"
    :filter-disabled="pickerSort !== 'default'"
    :z-index="zIndex"
    @close="close"
    @confirm="confirm"
    @toggle="toggleSelect"
    @update:keyword="queryApi.keyword.value = $event"
    @update:tag="queryApi.tag.value = $event"
    @update:sort-by="queryApi.sortBy.value = $event"
    @toggle-desc="queryApi.desc.value = !queryApi.desc.value"
  >
    <template #item-extra="{ item }">
      <ScoreBadge
        v-if="pickerSort !== 'default' && similarityById.has(item.id)"
        :score="similarityById.get(item.id) ?? 0"
      />
    </template>
    <template #extra-actions>
      <button
        type="button"
        class="min-w-28 whitespace-nowrap rounded-lg border px-3 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40"
        :class="
          pickerSort === 'prompt'
            ? 'border-blue-500 bg-blue-600 text-white'
            : 'border-gray-600 text-gray-300 hover:bg-gray-700'
        "
        :disabled="!sortAvailability.prompt || sortLoading"
        :title="
          sortAvailability.prompt
            ? '按当前提示词向量与图像向量的相似度排序'
            : '当前提示词未建立向量，无法排序'
        "
        @click="togglePickerSort('prompt')"
      >
        提示词相似度
      </button>
      <button
        type="button"
        class="min-w-28 whitespace-nowrap rounded-lg border px-3 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40"
        :class="
          pickerSort === 'firstImage'
            ? 'border-blue-500 bg-blue-600 text-white'
            : 'border-gray-600 text-gray-300 hover:bg-gray-700'
        "
        :disabled="!sortAvailability.first_image || sortLoading"
        :title="
          sortAvailability.first_image
            ? '按当前提示词首图向量与图像向量的相似度排序'
            : '首图不存在或未建立向量，无法排序'
        "
        @click="togglePickerSort('firstImage')"
      >
        首图相似度
      </button>
    </template>
  </EntityPickerModal>
</template>
