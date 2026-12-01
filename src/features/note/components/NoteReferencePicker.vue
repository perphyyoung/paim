<script setup lang="ts">
/**
 * 笔记引用选择器：图像 / 提示词两页签，搜索 + 分页加载 + 多选。
 * 只返回 id 与标签；插入 Markdown 的动作由调用方完成（光标处插入）。
 */
import { computed, ref, watch } from "vue";
import { commands, type ImageCard, type ListQuery, type PromptCard } from "@/bindings";
import { relativePathToAssetUrl } from "@/utils/assetUrl";
import { ModalZ } from "@/utils/modalZ";
import { noteDisplayTitle, type NotePickerItem } from "../noteMarkdown";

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
const keyword = ref("");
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

let searchTimer: ReturnType<typeof setTimeout> | undefined;
let imageSeq = 0;
let promptSeq = 0;

function query(offset: number): ListQuery {
  return {
    offset,
    limit: PAGE_SIZE,
    search: keyword.value.trim(),
    search_mode: "Substring",
    tags: [],
    inverted: false,
    sort: "updatedAt",
    desc: true,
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
    const result = await commands.listImagesPage(query(reset ? 0 : imageItems.value.length));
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
    const result = await commands.listPromptsPage(query(reset ? 0 : promptItems.value.length));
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

function reloadActive() {
  if (tab.value === "image") void loadImages(true);
  else void loadPrompts(true);
}

function switchTab(next: "image" | "prompt") {
  tab.value = next;
  if (next === "image" && imageItems.value.length === 0) void loadImages(true);
  if (next === "prompt" && promptItems.value.length === 0) void loadPrompts(true);
}

function selectImage(card: ImageCard) {
  const key = `image:${card.id}`;
  const next = new Map(selected.value);
  if (next.has(key)) next.delete(key);
  else next.set(key, { kind: "image", id: card.id, file_name: card.file_name });
  selected.value = next;
}

function selectPrompt(card: PromptCard) {
  const key = `prompt:${card.id}`;
  const next = new Map(selected.value);
  if (next.has(key)) next.delete(key);
  else next.set(key, { kind: "prompt", id: card.id, title: card.title, content: card.content });
  selected.value = next;
}

function isImageSelected(id: string): boolean {
  return selected.value.has(`image:${id}`);
}

function isPromptSelected(id: string): boolean {
  return selected.value.has(`prompt:${id}`);
}

function close() {
  emit("close");
}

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

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    selected.value = new Map();
    keyword.value = "";
    tab.value = "image";
    imageItems.value = [];
    promptItems.value = [];
    promptThumbs.value = {};
    imageTotal.value = 0;
    promptTotal.value = 0;
    void (async () => {
      await ensureDataDir();
      void loadImages(true);
    })();
  },
);

watch(keyword, () => {
  if (!props.open) return;
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => reloadActive(), 300);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 flex items-center justify-center bg-black/50"
      :style="{ zIndex: z }"
      @click.self="close"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="选择引用"
        class="flex h-[80vh] w-[80vw] max-h-[calc(100vh-80px)] max-w-[calc(100vw-80px)] flex-col rounded-lg border border-gray-700 bg-gray-800"
      >
        <div class="flex shrink-0 items-center gap-3 border-b border-gray-700 px-4 py-3">
          <div class="flex shrink-0 items-center gap-1">
            <button
              type="button"
              class="rounded-md px-3 py-1.5 text-sm"
              :class="
                tab === 'image' ? 'bg-blue-600 text-white' : 'text-gray-300 hover:bg-gray-700'
              "
              :aria-pressed="tab === 'image'"
              @click="switchTab('image')"
            >
              图像
            </button>
            <button
              type="button"
              class="rounded-md px-3 py-1.5 text-sm"
              :class="
                tab === 'prompt' ? 'bg-blue-600 text-white' : 'text-gray-300 hover:bg-gray-700'
              "
              :aria-pressed="tab === 'prompt'"
              @click="switchTab('prompt')"
            >
              提示词
            </button>
          </div>
          <input
            v-model="keyword"
            type="search"
            class="min-w-0 flex-1 rounded-lg border border-gray-600 bg-gray-800 px-3 py-1.5 text-sm text-gray-200 placeholder-gray-500"
            :placeholder="tab === 'image' ? '搜索文件名/备注/标签' : '搜索标题/内容/翻译/备注'"
            aria-label="搜索可引用内容"
          />
          <button
            type="button"
            class="shrink-0 rounded px-2 py-1 text-gray-400 hover:bg-gray-700"
            title="关闭"
            @click="close"
          >
            ✕
          </button>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto p-4">
          <template v-if="tab === 'image'">
            <div
              v-if="imageLoading && imageItems.length === 0"
              class="p-6 text-center text-sm text-gray-500"
            >
              加载中...
            </div>
            <div v-else-if="imageItems.length === 0" class="p-6 text-center text-sm text-gray-500">
              没有可引用的图像
            </div>
            <div v-else class="grid grid-cols-5 gap-3">
              <button
                v-for="img in imageItems"
                :key="img.id"
                type="button"
                class="group relative overflow-hidden rounded-lg border text-left"
                :class="
                  isImageSelected(img.id)
                    ? 'border-blue-500 ring-2 ring-blue-500/60'
                    : 'border-gray-700'
                "
                :aria-label="`选择图像 ${img.file_name}`"
                :aria-pressed="isImageSelected(img.id)"
                @click="selectImage(img)"
              >
                <img
                  v-if="thumbUrl(img)"
                  :src="thumbUrl(img)"
                  :alt="img.file_name"
                  class="aspect-square w-full object-cover"
                  decoding="async"
                />
                <div v-else class="aspect-square w-full bg-gray-900"></div>
                <span
                  class="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1.5 py-1 text-[11px] text-gray-100"
                >
                  {{ img.file_name }}
                </span>
                <span
                  v-if="isImageSelected(img.id)"
                  class="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[10px] font-semibold text-white shadow-sm"
                  aria-hidden="true"
                >
                  ✓
                </span>
              </button>
            </div>
            <div v-if="imageItems.length < imageTotal" class="mt-3 text-center">
              <button
                type="button"
                class="rounded-lg border border-gray-600 px-3 py-1.5 text-sm text-gray-300 hover:bg-gray-700"
                :disabled="imageLoading"
                @click="loadImages(false)"
              >
                加载更多
              </button>
            </div>
          </template>

          <template v-else>
            <div
              v-if="promptLoading && promptItems.length === 0"
              class="p-6 text-center text-sm text-gray-500"
            >
              加载中...
            </div>
            <div v-else-if="promptItems.length === 0" class="p-6 text-center text-sm text-gray-500">
              没有可引用的提示词
            </div>
            <div v-else class="grid grid-cols-2 gap-3">
              <button
                v-for="prompt in promptItems"
                :key="prompt.id"
                type="button"
                class="relative flex min-w-0 items-center gap-3 rounded-lg border px-3 py-2 pr-8 text-left"
                :class="
                  isPromptSelected(prompt.id)
                    ? 'border-blue-500 ring-2 ring-blue-500/60'
                    : 'border-gray-700'
                "
                :aria-label="`选择提示词 ${noteDisplayTitle(prompt)}`"
                :aria-pressed="isPromptSelected(prompt.id)"
                @click="selectPrompt(prompt)"
              >
                <img
                  v-if="promptThumbUrl(prompt.id)"
                  :src="promptThumbUrl(prompt.id)"
                  :alt="`${noteDisplayTitle(prompt)} 的首图`"
                  class="h-16 w-16 shrink-0 rounded object-cover"
                  decoding="async"
                />
                <div v-else class="h-16 w-16 shrink-0 rounded bg-gray-900" aria-hidden="true"></div>
                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-medium text-gray-100">
                    {{ noteDisplayTitle(prompt) }}
                  </p>
                  <p class="mt-1 line-clamp-2 whitespace-pre-wrap text-xs text-gray-400">
                    {{ prompt.content }}
                  </p>
                </div>
                <span
                  v-if="isPromptSelected(prompt.id)"
                  class="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[10px] font-semibold text-white"
                  aria-hidden="true"
                >
                  ✓
                </span>
              </button>
            </div>
            <div v-if="promptItems.length < promptTotal" class="mt-3 text-center">
              <button
                type="button"
                class="rounded-lg border border-gray-600 px-3 py-1.5 text-sm text-gray-300 hover:bg-gray-700"
                :disabled="promptLoading"
                @click="loadPrompts(false)"
              >
                加载更多
              </button>
            </div>
          </template>
        </div>

        <div
          class="flex shrink-0 items-center justify-end gap-2 border-t border-gray-700 px-4 py-3"
        >
          <span class="mr-auto text-sm text-gray-400">已选 {{ selectedCount }} 项</span>
          <button
            type="button"
            class="rounded-lg border border-gray-600 px-4 py-2 text-sm text-gray-200 hover:bg-gray-700"
            @click="close"
          >
            取消
          </button>
          <button
            type="button"
            class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="selectedCount === 0"
            @click="confirm"
          >
            插入引用
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
