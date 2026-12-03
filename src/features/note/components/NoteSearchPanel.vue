<script setup lang="ts">
/**
 * 笔记搜索面板：仿 chat-manager 全局搜索的覆盖式结果界面。
 * 独立查询（默认前 100 条命中笔记、最多展示 100 处命中），不改动主页列表筛选。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import SearchBar from "@/components/SearchBar.vue";
import SearchHighlightText from "@/components/SearchHighlightText.vue";
import { commands, type NoteCard } from "@/bindings";
import {
  buildNoteSearchView,
  type NoteSearchField,
  type NoteSearchJumpPayload,
  type SearchSegment,
} from "../noteSearchHighlight";
import { noteDisplayTitle } from "../noteMarkdown";
import { parseSearch, type ParsedSearch } from "@/utils/searchQuery";
import { readLocalStorageBoolean, writeLocalStorageBoolean } from "@/utils/localStorage";
import { addRecentSearch } from "@/features/search/recentSearches";

const MAX_RESULT_NOTES = 100;
const MAX_RESULT_HITS = 100;
const REGEX_KEY = "paim.search.regex.note";

const props = defineProps<{
  open: boolean;
  sortBy: string;
  sortDesc: boolean;
  total: number;
}>();

const emit = defineEmits<{
  (e: "close"): void;
  (e: "jump", payload: NoteSearchJumpPayload): void;
}>();

const dialogEl = ref<HTMLDialogElement | null>(null);
const searchBarRef = ref<InstanceType<typeof SearchBar> | null>(null);
const resultListEl = ref<HTMLElement | null>(null);
const keyword = ref("");
const regexMode = ref(readLocalStorageBoolean(REGEX_KEY, false));
const loading = ref(false);
const error = ref("");
const invalidRegex = ref(false);
const notes = ref<NoteCard[]>([]);
const resultTotal = ref(0);
const appliedSearch = ref<ParsedSearch>({ search: "", mode: "Substring" });
const activeIndex = ref(0);
let searchSeq = 0;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;

interface ResultCard {
  note: NoteCard;
  field: NoteSearchField;
  ordinalInNote: number;
  globalOrdinal: number;
  titleSegments: ReturnType<typeof buildNoteSearchView>["titleSegments"];
  snippetLines: SearchSegment[][];
}

const resultCards = computed<ResultCard[]>(() => {
  let ordinal = 0;
  const cards: ResultCard[] = [];
  for (const note of notes.value) {
    const view = buildNoteSearchView(note, appliedSearch.value);
    for (const hit of view.hits) {
      if (cards.length >= MAX_RESULT_HITS) break;
      ordinal += 1;
      cards.push({
        note,
        field: hit.field,
        ordinalInNote: hit.ordinalInNote,
        globalOrdinal: ordinal,
        titleSegments: view.titleSegments,
        snippetLines: hit.snippetLines,
      });
    }
  }
  return cards;
});

const statusText = computed(() => {
  if (invalidRegex.value) return "非法正则表达式";
  if (error.value) return error.value;
  if (loading.value) return "正在搜索...";
  if (!appliedSearch.value.search) return "输入关键词搜索标题和正文";
  const suffix = resultCards.value.length >= MAX_RESULT_HITS ? "（最多显示 100 处）" : "";
  return `命中 ${resultTotal.value} 条笔记 · 显示 ${resultCards.value.length} 处${suffix}`;
});

const searchPlaceholder = computed(() => `搜索标题/正文 · 最多显示 ${MAX_RESULT_HITS} 处`);
const regexSearchPlaceholder = computed(() => `正则搜索标题/正文 · 最多显示 ${MAX_RESULT_HITS} 处`);

async function runSearch(): Promise<void> {
  const my = ++searchSeq;
  const parsed = parseSearch(keyword.value, regexMode.value);
  appliedSearch.value = parsed;
  if (parsed.search) addRecentSearch(keyword.value, parsed.mode === "Regex");
  error.value = "";
  invalidRegex.value = false;
  if (!parsed.search) {
    notes.value = [];
    resultTotal.value = 0;
    activeIndex.value = 0;
    loading.value = false;
    return;
  }
  loading.value = true;
  try {
    const result = await commands.listNotesPage({
      offset: 0,
      limit: MAX_RESULT_NOTES,
      search: parsed.search,
      search_mode: parsed.mode,
      sort: props.sortBy,
      desc: props.sortDesc,
    });
    if (my !== searchSeq) return;
    invalidRegex.value = result.invalid_regex;
    notes.value = result.items;
    resultTotal.value = result.total;
    activeIndex.value = 0;
  } catch (e) {
    if (my !== searchSeq) return;
    error.value = `搜索失败：${e}`;
    notes.value = [];
    resultTotal.value = 0;
  } finally {
    if (my === searchSeq) loading.value = false;
  }
}

function scheduleSearch(): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => void runSearch(), 300);
}

function setRegexMode(value: boolean): void {
  regexMode.value = value;
  writeLocalStorageBoolean(REGEX_KEY, value);
  scheduleSearch();
}

function close(): void {
  emit("close");
}

function onDialogClose(): void {
  emit("close");
}

function jump(card: ResultCard): void {
  emit("jump", {
    note: card.note,
    field: card.field,
    ordinalInNote: card.ordinalInNote,
    query: appliedSearch.value,
  });
}

function moveActive(delta: number): void {
  if (!resultCards.value.length) return;
  const count = resultCards.value.length;
  activeIndex.value = (activeIndex.value + delta + count) % count;
}

function onKeydown(e: KeyboardEvent): void {
  if (e.isComposing) return;
  if (e.key === "ArrowDown") {
    e.preventDefault();
    moveActive(1);
    return;
  }
  if (e.key === "ArrowUp") {
    e.preventDefault();
    moveActive(-1);
    return;
  }
  if (e.key === "Home") {
    e.preventDefault();
    activeIndex.value = 0;
    return;
  }
  if (e.key === "End") {
    e.preventDefault();
    activeIndex.value = Math.max(0, resultCards.value.length - 1);
    return;
  }
  if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    const card = resultCards.value[activeIndex.value];
    if (card) jump(card);
  }
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      if (!dialogEl.value?.open) dialogEl.value?.showModal();
      await nextTick();
      searchBarRef.value?.focus();
      searchBarRef.value?.openRecent();
      return;
    }
    searchBarRef.value?.closeHelp();
    searchBarRef.value?.closeRecent();
    if (debounceTimer) clearTimeout(debounceTimer);
    searchSeq += 1;
    keyword.value = "";
    notes.value = [];
    resultTotal.value = 0;
    appliedSearch.value = { search: "", mode: "Substring" };
    loading.value = false;
    error.value = "";
    invalidRegex.value = false;
    activeIndex.value = 0;
    if (dialogEl.value?.open) dialogEl.value.close();
  },
);

watch([keyword, () => props.sortBy, () => props.sortDesc], () => {
  if (props.open) scheduleSearch();
});

watch(activeIndex, async () => {
  await nextTick();
  resultListEl.value
    ?.querySelector<HTMLElement>(`[data-hit-index="${activeIndex.value}"]`)
    ?.scrollIntoView({ block: "nearest" });
});

onBeforeUnmount(() => {
  if (debounceTimer) clearTimeout(debounceTimer);
});
</script>

<template>
  <dialog
    ref="dialogEl"
    class="note-search-dialog"
    aria-labelledby="note-search-title"
    data-shortcut-blocker
    data-navigation-dismiss
    @click.self="close"
    @close="onDialogClose"
    @keydown="onKeydown"
  >
    <header class="flex items-center justify-between gap-4 border-b border-gray-700 px-5 py-3">
      <div class="flex min-w-0 items-center gap-3">
        <h2 id="note-search-title" class="shrink-0 text-base font-semibold text-gray-100">
          笔记搜索
        </h2>
        <p class="truncate text-xs text-gray-400">↑↓ 选择 · Enter 跳转 · Esc 关闭</p>
      </div>
      <button
        type="button"
        aria-label="关闭搜索"
        title="关闭搜索"
        class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-700 hover:text-gray-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
        @click="close"
      >
        <svg
          viewBox="0 0 24 24"
          class="h-4 w-4"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </header>

    <div class="border-b border-gray-700 px-5 py-3">
      <SearchBar
        ref="searchBarRef"
        v-model="keyword"
        :regex-mode="regexMode"
        scope="note"
        id="note-search-panel-input"
        label="搜索笔记"
        :help-teleport="false"
        :description="`共 ${props.total} 条笔记`"
        :placeholder="searchPlaceholder"
        :regex-placeholder="regexSearchPlaceholder"
        @update:regex-mode="setRegexMode"
      />
    </div>

    <p role="status" aria-live="polite" class="px-5 py-2 text-xs text-gray-400">
      {{ statusText }}
    </p>

    <div ref="resultListEl" role="listbox" aria-label="笔记搜索命中" class="note-search-results">
      <button
        v-for="(card, i) in resultCards"
        :key="`${card.note.id}-${card.field}-${card.ordinalInNote}`"
        type="button"
        role="option"
        :aria-selected="i === activeIndex"
        :data-hit-index="i"
        class="note-search-card"
        :class="i === activeIndex ? 'is-active' : ''"
        @mouseenter="activeIndex = i"
        @click="jump(card)"
      >
        <div class="flex min-w-0 items-center gap-2">
          <span class="rounded bg-gray-700 px-1.5 py-0.5 text-[11px] text-gray-300">
            {{ card.field === "title" ? "标题命中" : "正文命中" }}
          </span>
          <span class="truncate text-sm font-medium text-gray-100">
            <SearchHighlightText :segments="card.titleSegments" />
          </span>
          <span class="ml-auto shrink-0 text-[11px] tabular-nums text-gray-500">
            {{ card.globalOrdinal }}
          </span>
        </div>
        <div v-if="card.snippetLines.length" class="note-search-snippet mt-1 grid gap-y-0.5">
          <div
            v-for="(line, lineIndex) in card.snippetLines"
            :key="lineIndex"
            class="truncate text-xs text-gray-400"
            :data-snippet-line="lineIndex"
          >
            <SearchHighlightText :segments="line" />
          </div>
        </div>
      </button>

      <p
        v-if="!loading && !resultCards.length && keyword.trim()"
        class="px-5 py-10 text-center text-sm text-gray-500"
      >
        {{ invalidRegex || error ? "无法完成搜索" : "没有匹配的笔记" }}
      </p>
      <p
        v-else-if="!loading && !keyword.trim()"
        class="px-5 py-10 text-center text-sm text-gray-500"
      >
        输入关键词后显示命中卡片
      </p>
    </div>
  </dialog>
</template>

<style scoped>
.note-search-dialog {
  position: fixed;
  inset: 4rem 5vw auto;
  width: auto;
  max-width: none;
  max-height: calc(100dvh - 5rem);
  margin: 0;
  padding: 0;
  overflow: hidden;
  flex-direction: column;
  border: 1px solid #374151;
  border-radius: 0.75rem;
  background: #1f2937;
  color: #e5e7eb;
  box-shadow: 0 24px 64px rgb(0 0 0 / 0.5);
}

.note-search-dialog[open] {
  display: flex;
}

.note-search-dialog:modal {
  overscroll-behavior: contain;
}

.note-search-dialog::backdrop {
  background: rgb(0 0 0 / 0.55);
  overflow: hidden;
  overscroll-behavior: contain;
}

.note-search-results {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-content: start;
  gap: 0.625rem 0.875rem;
  min-height: 0;
  flex: 1;
  overflow-y: auto;
  padding: 0 1.25rem 1.25rem;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

.note-search-results > p {
  grid-column: 1 / -1;
}

.note-search-snippet {
  grid-template-rows: repeat(3, 1rem);
  line-height: 1rem;
}

.note-search-card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  border: 1px solid transparent;
  border-radius: 0.5rem;
  padding: 0.625rem 0.75rem;
  text-align: start;
  transition:
    background-color 120ms ease,
    border-color 120ms ease;
}

.note-search-card:hover {
  background: rgb(255 255 255 / 0.04);
}

.note-search-card.is-active {
  border-color: #3b82f6;
  background: rgb(59 130 246 / 0.12);
}

.note-search-card:focus-visible {
  outline: 2px solid #60a5fa;
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .note-search-card {
    transition: none;
  }
}
</style>
