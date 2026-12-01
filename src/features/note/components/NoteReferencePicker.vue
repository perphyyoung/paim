<script setup lang="ts">
/**
 * 笔记引用选择器：图像 / 提示词两页签，共用实体选择器的筛选栏与网格。
 * 只返回 id 与展示辅助字段；插入 Markdown 的动作由调用方完成（光标处插入）。
 */
import { computed, ref, watch } from "vue";
import { commands, type ImageCard, type ListQuery, type PromptCard } from "@/bindings";
import { relativePathToAssetUrl } from "@/utils/assetUrl";
import { ModalZ } from "@/utils/modalZ";
import { noteDisplayTitle, type NotePickerItem } from "../noteMarkdown";
import EntityPickerModal from "@/features/picker/EntityPickerModal.vue";
import { usePickerQuery } from "@/features/picker/usePickerQuery";
import type { PickerSortOption, PickerTab, PickerView } from "@/features/picker/types";

const props = withDefaults(
  defineProps<{
    open: boolean;
    z?: number;
  }>(),
  { z: ModalZ.noteReferencePicker },
);

const emit = defineEmits<{
  (e: "close"): void;
  (e: "confirm", items: NotePickerItem[]): void;
}>();

const PAGE_SIZE = 100;
const tab = ref<"image" | "prompt">("image");
const dataDir = ref("");

const imageItems = ref<ImageCard[]>([]);
const imageTotal = ref(0);
const imageLoading = ref(false);
const promptItems = ref<PromptCard[]>([]);
const promptTotal = ref(0);
const promptLoading = ref(false);
const promptThumbs = ref<Record<string, string>>({});

const selected = ref<Map<string, NotePickerItem>>(new Map());
const selectedCount = computed(() => selected.value.size);
const selectedKeys = computed(() => new Set(selected.value.keys()));

const IMAGE_SORT_OPTIONS: PickerSortOption[] = [
  { value: "updatedAt", label: "更新时间" },
  { value: "createdAt", label: "导入时间" },
  { value: "fileName", label: "文件名" },
  { value: "fileSize", label: "文件大小" },
];
const PROMPT_SORT_OPTIONS: PickerSortOption[] = [
  { value: "updatedAt", label: "更新时间" },
  { value: "createdAt", label: "创建时间" },
  { value: "title", label: "标题" },
];
const TABS: PickerTab[] = [
  {
    key: "image",
    label: "图像",
    layout: "tiles",
    searchPlaceholder: "搜索文件名/备注/标签",
    sortOptions: IMAGE_SORT_OPTIONS,
  },
  {
    key: "prompt",
    label: "提示词",
    layout: "rows",
    searchPlaceholder: "搜索标题/内容/翻译/备注",
    sortOptions: PROMPT_SORT_OPTIONS,
  },
];

let imageSeq = 0;
let promptSeq = 0;
let switchingTab = false;

const query = usePickerQuery({
  onChange: () => {
    if (switchingTab) return;
    reloadActive();
  },
  onFilterChange: () => {
    if (switchingTab) return;
    selected.value = new Map();
  },
});

function listQuery(offset: number): ListQuery {
  return {
    offset,
    limit: PAGE_SIZE,
    search: query.keyword.value.trim(),
    search_mode: "Substring",
    tags: query.tag.value ? [query.tag.value] : [],
    inverted: false,
    sort: query.sortBy.value,
    desc: query.desc.value,
    seed: null,
  };
}

function thumbUrl(card: ImageCard): string {
  return card.thumbnail_path ? relativePathToAssetUrl(dataDir.value, card.thumbnail_path) : "";
}

function promptThumbUrl(id: string): string {
  return promptThumbs.value[id] ?? "";
}

async function ensureDataDir(): Promise<void> {
  if (dataDir.value) return;
  try {
    dataDir.value = await commands.getDataDir();
  } catch {
    dataDir.value = "";
  }
}

async function loadPromptThumbs(ids: string[], my: number, reset: boolean): Promise<void> {
  if (ids.length === 0) return;
  await ensureDataDir();
  if (my !== promptSeq) return;
  try {
    const raw = await commands.getPromptThumbs(ids);
    if (my !== promptSeq) return;
    const next = reset ? {} : { ...promptThumbs.value };
    for (const [id, relPath] of Object.entries(raw)) {
      next[id] = relativePathToAssetUrl(dataDir.value, relPath);
    }
    promptThumbs.value = next;
  } catch {
    if (my === promptSeq && reset) promptThumbs.value = {};
  }
}

async function loadImages(reset: boolean) {
  if (imageLoading.value) return;
  const my = ++imageSeq;
  imageLoading.value = true;
  try {
    const result = await commands.listImagesPage(listQuery(reset ? 0 : imageItems.value.length));
    if (my !== imageSeq) return;
    imageItems.value = reset ? result.items : [...imageItems.value, ...result.items];
    imageTotal.value = result.total;
  } catch {
    imageItems.value = reset ? [] : imageItems.value;
    imageTotal.value = reset ? 0 : imageTotal.value;
  } finally {
    if (my === imageSeq) imageLoading.value = false;
  }
}

async function loadPrompts(reset: boolean) {
  if (promptLoading.value) return;
  const my = ++promptSeq;
  promptLoading.value = true;
  try {
    const result = await commands.listPromptsPage(listQuery(reset ? 0 : promptItems.value.length));
    if (my !== promptSeq) return;
    promptItems.value = reset ? result.items : [...promptItems.value, ...result.items];
    promptTotal.value = result.total;
    void loadPromptThumbs(
      result.items.map((item) => item.id),
      my,
      reset,
    );
  } catch {
    promptItems.value = reset ? [] : promptItems.value;
    promptTotal.value = reset ? 0 : promptTotal.value;
  } finally {
    if (my === promptSeq) promptLoading.value = false;
  }
}

async function loadTags() {
  try {
    const data = await commands.getTagData(tab.value === "image" ? "image" : "prompt");
    query.tags.value = (data.tags ?? []).map((t) => t.name);
  } catch {
    query.tags.value = [];
  }
}

function reloadActive() {
  if (tab.value === "image") void loadImages(true);
  else void loadPrompts(true);
}

function switchTab(next: "image" | "prompt") {
  if (next === tab.value) return;
  switchingTab = true;
  query.cancel();

  query.keyword.value = "";
  query.tag.value = "";
  query.sortBy.value = "updatedAt";
  query.desc.value = true;
  query.tags.value = [];
  tab.value = next;
  query.cancel();

  switchingTab = false;
  void loadTags();
  void (next === "image" ? loadImages(true) : loadPrompts(true));
}

const views = computed<PickerView[]>(() => {
  if (tab.value === "image") {
    return imageItems.value.map((img) => ({
      id: `image:${img.id}`,
      ariaLabel: `选择图像 ${img.file_name}`,
      fileName: img.file_name,
      thumbUrl: thumbUrl(img),
      thumbAlt: img.file_name,
    }));
  }
  return promptItems.value.map((prompt) => {
    const title = noteDisplayTitle(prompt);
    return {
      id: `prompt:${prompt.id}`,
      ariaLabel: `选择提示词 ${title}`,
      title,
      subtitle: prompt.content,
      thumbUrl: promptThumbUrl(prompt.id),
      thumbAlt: `${title} 的首图`,
    };
  });
});

function toggle(key: string) {
  const next = new Map(selected.value);
  if (next.has(key)) {
    next.delete(key);
    selected.value = next;
    return;
  }
  const separator = key.indexOf(":");
  const kind = key.slice(0, separator);
  const id = key.slice(separator + 1);
  if (kind === "image") {
    const img = imageItems.value.find((item) => item.id === id);
    if (img) next.set(key, { kind: "image", id, file_name: img.file_name });
  } else {
    const prompt = promptItems.value.find((item) => item.id === id);
    if (prompt) {
      next.set(key, {
        kind: "prompt",
        id,
        title: prompt.title,
        content: prompt.content,
      });
    }
  }
  selected.value = next;
}

const infoText = computed(() => {
  const currentTotal = tab.value === "image" ? imageTotal.value : promptTotal.value;
  const shown = views.value.length;
  const hasFilter = !!query.keyword.value.trim() || !!query.tag.value;
  const base = hasFilter
    ? `找到 ${currentTotal} 条匹配内容，显示前 ${shown} 条`
    : `共 ${currentTotal} 条，显示前 ${shown} 条`;
  return `${base} · 已选 ${selectedCount.value} 项`;
});

const emptyText = computed(() =>
  tab.value === "image" ? "没有可引用的图像" : "没有可引用的提示词",
);

const activeLoading = computed(() =>
  tab.value === "image" ? imageLoading.value : promptLoading.value,
);

async function withImagePaths(item: NotePickerItem): Promise<NotePickerItem> {
  if (item.kind !== "image") return item;
  try {
    const img = await commands.getImageDetail(item.id);
    return { ...item, file_name: img.file_name, relative_path: img.relative_path };
  } catch {
    return item;
  }
}

async function confirm() {
  emit("confirm", await Promise.all(Array.from(selected.value.values()).map(withImagePaths)));
}

function close() {
  emit("close");
}

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    selected.value = new Map();
    query.keyword.value = "";
    query.tag.value = "";
    query.sortBy.value = "updatedAt";
    query.desc.value = true;
    query.tags.value = [];
    tab.value = "image";
    imageItems.value = [];
    promptItems.value = [];
    promptThumbs.value = {};
    imageTotal.value = 0;
    promptTotal.value = 0;
    void (async () => {
      await ensureDataDir();
      void loadImages(true);
      void loadTags();
    })();
  },
);
</script>

<template>
  <EntityPickerModal
    :open="open"
    title="选择引用"
    :tabs="TABS"
    :active-tab="tab"
    :views="views"
    :selected-keys="selectedKeys"
    :loading="activeLoading"
    :empty-text="emptyText"
    :info-text="infoText"
    confirm-label="插入引用"
    :confirm-disabled="selectedCount === 0"
    :keyword="query.keyword.value"
    :tag="query.tag.value"
    :tags="query.tags.value"
    :sort-by="query.sortBy.value"
    :desc="query.desc.value"
    :z-index="z"
    :filter-panel-z-index="ModalZ.noteReferencePickerChild"
    @close="close"
    @confirm="confirm"
    @toggle="toggle"
    @update:active-tab="switchTab($event as 'image' | 'prompt')"
    @update:keyword="query.keyword.value = $event"
    @update:tag="query.tag.value = $event"
    @update:sort-by="query.sortBy.value = $event"
    @toggle-desc="query.desc.value = !query.desc.value"
  />
</template>
