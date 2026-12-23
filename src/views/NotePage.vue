<script setup lang="ts">
/**
 * 笔记主页：左侧笔记列表，右侧笔记详情（标题、操作、Markdown 编辑 / 预览、状态栏）。
 *
 * 引用以自定义占位符存在正文里（`[[paim:image:<id>]]` / `[[paim:prompt:<id>]]`），
 * 保存时由后端重建派生关系表；本页只负责展示、编辑、插入占位符与打开对侧详情。
 */
import {
  computed,
  nextTick,
  onActivated,
  onDeactivated,
  onMounted,
  onUnmounted,
  ref,
  watch,
} from "vue";
import { onBeforeRouteLeave } from "vue-router";
import {
  commands,
  type NoteCard,
  type NoteDetail,
  type NoteEditView,
  type NoteListQuery,
} from "@/bindings";
import BatchActionBar from "@/components/BatchActionBar.vue";
import ConfirmDialog from "@/components/ConfirmDialog.vue";
import CloseButton from "@/components/CloseButton.vue";
import MediaCard from "@/components/MediaCard.vue";
import NestedDetailSlots from "@/components/NestedDetailSlots.vue";
import SortGroup from "@/components/SortGroup.vue";
import TrashOverlay from "@/components/TrashOverlay.vue";
import { useBatchSelection } from "@/composables/useBatchSelection";
import { provideNestedDetails } from "@/composables/useNestedDetails";
import { usePageStaleReload } from "@/composables/usePageStaleReload";
import { useToast } from "@/components/useToast";
import { shortcutOverlayGuard } from "@/utils/overlay";
import { isTextEditingTarget } from "@/utils/focus";
import NoteMarkdownView from "@/features/note/components/NoteMarkdownView.vue";
import NoteReferencePicker from "@/features/note/components/NoteReferencePicker.vue";
import NoteSearchPanel from "@/features/note/components/NoteSearchPanel.vue";
import SimilarSearchModal from "@/features/similarity/SimilarSearchModal.vue";
import { buildNoteSourceHtml } from "@/features/note/noteSourceHighlight";
import { caretLine, deleteLines, moveLines, selectionLines } from "@/features/note/noteLineOps";
import {
  buildScrollSyncPoints,
  findPreviewBlockForLine,
  mapPreviewToSource,
  mapSourceToPreview,
  type ScrollSyncPair,
  type ScrollSyncPoint,
} from "@/features/note/noteScrollSync";
import { findTextRanges, type NoteSearchJumpPayload } from "@/features/note/noteSearchHighlight";
import {
  findPreviewHitRange,
  highlightPreviewRange,
  scrollPreviewToRange,
  type PreviewHighlight,
} from "@/features/note/noteSearchJump";
import { useNoteHistory, type NoteHistorySnapshot } from "@/features/note/useNoteHistory";
import {
  buildNoteRefBlock,
  clampImageHeight,
  findNoteRefAtOffset,
  getImageGroupHeight,
  getNoteRefOccurrences,
  IMAGE_HEIGHT,
  insertNoteRefBlockAtCursor,
  noteDisplayTitle,
  reorderNoteRefs,
  setImageGroupHeight,
  type NotePickerItem,
  type NoteRefOccurrence,
} from "@/features/note/noteMarkdown";
import type {
  NoteImageRenderRef,
  NoteImageResizeRequest,
  NotePromptRenderRef,
} from "@/features/note/noteRender";
import { relativePathToAssetUrl } from "@/utils/assetUrl";
import { formatLocalTime } from "@/utils/date";
import {
  readLocalStorageBoolean,
  readLocalStorageString,
  writeLocalStorageBoolean,
  writeLocalStorageString,
} from "@/utils/localStorage";
import { scrollBehavior, scrollElementToAsync } from "@/utils/scroll";

const PAGE_SIZE = 100;
const SORT_KEY = "note.sortBy";
const SORT_DESC_KEY = "note.sortDesc";
const LIST_COLLAPSED_KEY = "note.listCollapsed";

const SORT_OPTIONS = [
  { value: "updatedAt", label: "更新时间" },
  { value: "createdAt", label: "创建时间" },
  { value: "title", label: "标题" },
];

const { showToast } = useToast();
const nested = provideNestedDetails(showToast);

const dataDir = ref("");
const items = ref<NoteCard[]>([]);
const total = ref(0);
const loading = ref(false);
const loadingMore = ref(false);
const searchPanelOpen = ref(false);
const sortBy = ref(readLocalStorageString(SORT_KEY, "updatedAt", { emptyAsFallback: true }));
const sortDesc = ref(readLocalStorageBoolean(SORT_DESC_KEY, true));
const listCollapsed = ref(readLocalStorageBoolean(LIST_COLLAPSED_KEY, false));
const listEl = ref<HTMLElement | null>(null);

function toggleListCollapsed() {
  listCollapsed.value = !listCollapsed.value;
  writeLocalStorageBoolean(LIST_COLLAPSED_KEY, listCollapsed.value);
  if (listCollapsed.value) batch.exitBatch();
}

let loadSeq = 0;
let autoOpenFirst = true;

function buildQuery(offset: number): NoteListQuery {
  return {
    offset,
    limit: PAGE_SIZE,
    search: "",
    search_mode: "Substring",
    sort: sortBy.value,
    desc: sortDesc.value,
  };
}

const hasMore = computed(() => items.value.length < total.value);

async function load(reset: boolean) {
  const my = ++loadSeq;
  if (reset) loading.value = true;
  else loadingMore.value = true;
  try {
    const result = await commands.listNotesPage(buildQuery(reset ? 0 : items.value.length));
    if (my !== loadSeq) return;
    total.value = result.total;
    items.value = reset ? result.items : [...items.value, ...result.items];
    if (autoOpenFirst) {
      autoOpenFirst = false;
      const first = items.value[0];
      if (first && selectedId.value === null && !editing.value && !dirty.value) {
        void openNote(first.id);
      }
    }
  } catch (e) {
    showToast(`加载笔记失败：${e}`, "error");
  } finally {
    if (my === loadSeq) {
      loading.value = false;
      loadingMore.value = false;
    }
  }
}

function onListScroll() {
  const el = listEl.value;
  if (!el || loading.value || loadingMore.value || !hasMore.value) return;
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 200) void load(false);
}

function setSortBy(value: string) {
  sortBy.value = value;
  writeLocalStorageString(SORT_KEY, value);
}

function toggleSortDesc() {
  sortDesc.value = !sortDesc.value;
  writeLocalStorageBoolean(SORT_DESC_KEY, sortDesc.value);
}

watch([sortBy, sortDesc], () => void load(true));

// —— 笔记搜索面板 ——
const jumpStatus = ref("");
let jumpSeq = 0;
let currentHighlight: PreviewHighlight | null = null;
let highlightTimer: ReturnType<typeof setTimeout> | undefined;

function clearSearchHighlight(): void {
  if (highlightTimer) clearTimeout(highlightTimer);
  highlightTimer = undefined;
  currentHighlight?.clear();
  currentHighlight = null;
}

function openSearchPanel(): void {
  clearSearchHighlight();
  searchPanelOpen.value = true;
}

async function jumpToSearchHit(payload: NoteSearchJumpPayload): Promise<void> {
  const my = ++jumpSeq;
  searchPanelOpen.value = false;
  await nextTick();
  if (selectedId.value !== payload.note.id || !detail.value) {
    let openPromise: Promise<void> | undefined;
    guardInvalidDraft(() => {
      openPromise = (async () => {
        await flushSave();
        await openNote(payload.note.id);
      })();
    });
    if (!openPromise) return;
    await openPromise;
  }
  await nextTick();
  if (my !== jumpSeq) return;
  clearSearchHighlight();

  if (payload.field === "title") {
    const ranges = findTextRanges(draftTitle.value, payload.query);
    const range = ranges[payload.ordinalInNote - 1] ?? ranges[0];
    if (titleEl.value && range) {
      titleEl.value.focus({ preventScroll: true });
      titleEl.value.setSelectionRange(range.start, range.end);
      jumpStatus.value = `已定位标题第 ${payload.ordinalInNote} 处命中`;
    } else {
      jumpStatus.value = "已打开笔记，但未找到标题位置";
    }
    return;
  }

  if (editView.value === "edit") {
    const ranges = findTextRanges(draftContent.value, payload.query);
    const range = ranges[payload.ordinalInNote - 1] ?? ranges[0];
    if (textareaEl.value && range) {
      textareaEl.value.focus({ preventScroll: true });
      textareaEl.value.setSelectionRange(range.start, range.end);
      scrollTextareaToCaret(textareaEl.value, range.start);
      jumpStatus.value = "已定位正文命中";
    } else {
      jumpStatus.value = "已打开笔记，但未找到正文位置";
    }
    return;
  }

  const preview = detailEl.value?.querySelector<HTMLElement>("[data-note-preview]");
  const range = preview ? findPreviewHitRange(preview, payload.query, payload.ordinalInNote) : null;
  if (!preview || !range) {
    jumpStatus.value = "已打开笔记，但未找到可定位的正文位置";
    return;
  }
  await runWithScrollSyncSuppressed("preview", () => scrollPreviewToRange(preview, range));
  if (my !== jumpSeq) return;
  currentHighlight = highlightPreviewRange(range);
  preview.focus({ preventScroll: true });
  jumpStatus.value = "已定位正文命中";
  highlightTimer = setTimeout(() => clearSearchHighlight(), 3000);
}

// —— 详情 / 编辑态 ——
const selectedId = ref<string | null>(null);
const detail = ref<NoteDetail | null>(null);
const detailLoading = ref(false);
const editing = ref(false);
const draftTitle = ref("");
const draftContent = ref("");
const titleTouched = ref(false);
const textareaEl = ref<HTMLTextAreaElement | null>(null);
const titleEl = ref<HTMLInputElement | null>(null);
const detailEl = ref<HTMLElement | null>(null);
const sourceHtml = computed(() => buildNoteSourceHtml(draftContent.value));

function syncSourceHighlight(textarea: HTMLTextAreaElement): void {
  const highlight = textarea.parentElement?.querySelector<HTMLElement>(
    "[data-note-source-highlight]",
  );
  if (!highlight) return;
  highlight.scrollTop = textarea.scrollTop;
  highlight.scrollLeft = textarea.scrollLeft;
}

function onSourceScroll(event: Event): void {
  const textarea = event.currentTarget as HTMLTextAreaElement;
  syncSourceHighlight(textarea);
  if (suppressSourceScrollSync > 0) return;
  syncPreviewFromSource(textarea);
}

function syncAllSourceHighlights(): void {
  document
    .querySelectorAll<HTMLTextAreaElement>("[data-note-source-input]")
    .forEach(syncSourceHighlight);
}

watch(draftContent, async () => {
  scrollSyncCache = null;
  await nextTick();
  syncAllSourceHighlights();
});

const noteHistory = useNoteHistory(10);
let suppressHistory = false;

function currentCaret(): NoteHistorySnapshot["caret"] {
  const active = document.activeElement;
  const title = titleEl.value;
  const textarea = textareaEl.value;
  if (title && active === title) {
    return { field: "title", start: title.selectionStart ?? 0, end: title.selectionEnd ?? 0 };
  }
  if (textarea && active === textarea) {
    return {
      field: "content",
      start: textarea.selectionStart ?? 0,
      end: textarea.selectionEnd ?? 0,
    };
  }
  return { field: null, start: 0, end: 0 };
}

function historySnapshot(caret = currentCaret()): NoteHistorySnapshot {
  return { title: draftTitle.value, content: draftContent.value, caret };
}

function setDraftWithHistory(
  next: string,
  caret: NoteHistorySnapshot["caret"] | null = null,
  coalesceKey: string | null = null,
): void {
  suppressHistory = true;
  draftContent.value = next;
  suppressHistory = false;
  noteHistory.record(historySnapshot(caret ?? currentCaret()), { coalesceKey });
}

function applyHistorySnapshot(snapshot: NoteHistorySnapshot): void {
  suppressHistory = true;
  draftTitle.value = snapshot.title;
  draftContent.value = snapshot.content;
  suppressHistory = false;
  void nextTick(() => {
    if (snapshot.caret.field === "title" && titleEl.value) {
      titleEl.value.focus({ preventScroll: true });
      titleEl.value.setSelectionRange(snapshot.caret.start, snapshot.caret.end);
    } else if (snapshot.caret.field === "content" && textareaEl.value) {
      textareaEl.value.focus({ preventScroll: true });
      textareaEl.value.setSelectionRange(snapshot.caret.start, snapshot.caret.end);
    }
  });
}

interface ImageHeightPanelState {
  occurrence: number;
  x: number;
  y: number;
  bottom: number;
  height: number;
}
const imageHeightPanel = ref<ImageHeightPanelState | null>(null);
const imageHeightPanelStyle = computed(() => {
  const panel = imageHeightPanel.value;
  if (!panel) return {};
  const width = 260;
  const height = 88;
  const viewportWidth = typeof window === "undefined" ? 1024 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 768 : window.innerHeight;
  const left = Math.max(8, Math.min(panel.x, viewportWidth - width - 8));
  const below = panel.bottom + 8;
  const top = below + height > viewportHeight ? Math.max(8, panel.y - height - 8) : below;
  return { left: `${left}px`, top: `${top}px`, width: `${width}px` };
});

type SaveState = "idle" | "pending" | "saving" | "saved" | "error";
const SAVE_DELAY_MS = 600;
const saveState = ref<SaveState>("idle");
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saving = false;
let pendingSave = false;
let saveSeq = 0;
let suppressAutoSave = false;
const saveStatusText = computed(
  () =>
    ({
      idle: "",
      pending: "待保存",
      saving: "保存中…",
      saved: "已保存",
      error: "保存失败，重试",
    })[saveState.value],
);

const SPLIT_MIN_WIDTH = 700;
const editViewPreference = ref<NoteEditView>("split");
const splitAvailable = ref(true);
const editView = computed<NoteEditView>(() =>
  editViewPreference.value === "split" && !splitAvailable.value ? "edit" : editViewPreference.value,
);
const pendingNewNoteEditView = ref<NoteEditView | null>(null);
let detailResizeObserver: ResizeObserver | undefined;
let editViewWriteSeq = 0;

function normalizedEditView(value: NoteEditView | undefined): NoteEditView {
  return value === "edit" || value === "preview" ? value : "split";
}

async function setEditView(view: NoteEditView, persist = false): Promise<void> {
  if (!editing.value) return;
  if (view === "split" && !splitAvailable.value) return;
  const previous = editViewPreference.value;
  editViewPreference.value = view;
  if (!persist) return;

  const noteId = selectedId.value;
  const seq = ++editViewWriteSeq;
  if (!noteId) {
    pendingNewNoteEditView.value = view;
    return;
  }
  try {
    await commands.setNoteEditView(noteId, view);
    if (seq === editViewWriteSeq && detail.value?.note.id === noteId) {
      detail.value.note.edit_view = view;
    }
  } catch (e) {
    if (seq === editViewWriteSeq && editViewPreference.value === view) {
      editViewPreference.value = previous;
    }
    showToast(`保存编辑视图失败：${e}`, "error");
  }
}

function updateSplitAvailability(width: number) {
  splitAvailable.value = width >= SPLIT_MIN_WIDTH;
}

const baselineTitle = computed(() => detail.value?.note.title ?? "");
const baselineContent = computed(() => detail.value?.note.content_md ?? "");
const dirty = computed(
  () =>
    editing.value &&
    (draftTitle.value !== baselineTitle.value || draftContent.value !== baselineContent.value),
);
const hasTitle = computed(() => draftTitle.value.trim() !== "");
const hasDraftContent = computed(() => hasTitle.value || draftContent.value.trim() !== "");
const titleInvalid = computed(
  () =>
    editing.value &&
    !hasTitle.value &&
    (titleTouched.value || dirty.value || detail.value?.note.title === ""),
);
const titleInputInvalid = computed(
  () => editing.value && !hasTitle.value && (titleTouched.value || dirty.value),
);
const canSave = computed(() => editing.value && dirty.value && hasTitle.value);
const statusText = computed(() => (titleInvalid.value ? "标题不能为空" : saveStatusText.value));
const detailMetaText = computed(() => {
  const d = detail.value;
  if (!d) return "";
  const imageCount = d.images.filter((item) => !item.is_deleted).length;
  const promptCount = d.prompts.filter((item) => !item.is_deleted).length;
  const count =
    imageCount === 0 && promptCount === 0 ? "无引用" : `图像 ${imageCount} · 提示词 ${promptCount}`;
  return `${count} · ${formatLocalTime(d.note.updated_at)}`;
});

interface ConfirmState {
  open: boolean;
  title: string;
  message: string;
  danger: boolean;
  action: (() => void | Promise<void>) | null;
}

const confirmState = ref<ConfirmState>({
  open: false,
  title: "",
  message: "",
  danger: false,
  action: null,
});

function askConfirm(
  title: string,
  message: string,
  action: () => void | Promise<void>,
  danger = false,
) {
  confirmState.value = { open: true, title, message, danger, action };
}

function runConfirm() {
  const action = confirmState.value.action;
  confirmState.value.open = false;
  confirmState.value.action = null;
  if (action) void action();
}

function cancelConfirm() {
  confirmState.value.open = false;
  confirmState.value.action = null;
}

async function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (canSave.value) await save();
}

function guardInvalidDraft(action: () => void) {
  if (editing.value && dirty.value && !hasTitle.value) {
    askConfirm("标题不能为空", "标题不能为空，草稿将丢失。", action, true);
    return;
  }
  action();
}

async function openNote(id: string) {
  saveSeq += 1;
  pendingSave = false;
  saving = false;
  detailLoading.value = true;
  suppressAutoSave = true;
  suppressHistory = true;
  titleTouched.value = false;
  imageHeightPanel.value = null;
  try {
    detail.value = await commands.getNote(id);
    editViewPreference.value = normalizedEditView(detail.value.note.edit_view);
    pendingNewNoteEditView.value = null;
    selectedId.value = id;
    editing.value = true;
    draftTitle.value = detail.value.note.title;
    draftContent.value = detail.value.note.content_md;
    noteHistory.reset(historySnapshot());
    clearDraftRefs();
    saveState.value = "saved";
  } catch (e) {
    showToast(`打开笔记失败：${e}`, "error");
  } finally {
    detailLoading.value = false;
    await nextTick();
    suppressAutoSave = false;
    suppressHistory = false;
  }
}

function selectNote(card: NoteCard) {
  if (selectedId.value === card.id && detail.value) return;
  guardInvalidDraft(() => {
    void (async () => {
      await flushSave();
      await openNote(card.id);
    })();
  });
}

function startNew() {
  guardInvalidDraft(() => void startNewNow());
}

async function startNewNow() {
  await flushSave();
  saveSeq += 1;
  pendingSave = false;
  saving = false;
  suppressAutoSave = true;
  suppressHistory = true;
  titleTouched.value = false;
  imageHeightPanel.value = null;
  detail.value = null;
  selectedId.value = null;
  editing.value = true;
  editViewPreference.value = "split";
  pendingNewNoteEditView.value = null;
  draftTitle.value = "";
  draftContent.value = "";
  noteHistory.reset(historySnapshot());
  clearDraftRefs();
  saveState.value = "idle";
  await nextTick();
  suppressAutoSave = false;
  suppressHistory = false;
  titleEl.value?.focus();
}

async function save() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  if (saving) {
    pendingSave = true;
    return;
  }
  if (!canSave.value) return;

  const my = ++saveSeq;
  saving = true;
  saveState.value = "saving";
  try {
    const created = !detail.value;
    const result = detail.value
      ? await commands.updateNote(detail.value.note.id, draftTitle.value, draftContent.value)
      : await commands.createNote(draftTitle.value, draftContent.value);
    if (my !== saveSeq) return;
    detail.value = result;
    selectedId.value = result.note.id;
    if (created && pendingNewNoteEditView.value) {
      const pendingView = pendingNewNoteEditView.value;
      try {
        if (pendingView !== result.note.edit_view) {
          await commands.setNoteEditView(result.note.id, pendingView);
          result.note.edit_view = pendingView;
        }
      } catch (e) {
        showToast(`保存编辑视图失败：${e}`, "error");
      }
    }
    pendingNewNoteEditView.value = null;
    suppressAutoSave = true;
    suppressHistory = true;
    draftTitle.value = result.note.title;
    draftContent.value = result.note.content_md;
    noteHistory.replacePresent(historySnapshot());
    await nextTick();
    suppressAutoSave = false;
    suppressHistory = false;
    clearDraftRefs();
    saveState.value = "saved";
    await load(true);
  } catch (e) {
    if (my === saveSeq) saveState.value = "error";
  } finally {
    saving = false;
    if (my === saveSeq && pendingSave) {
      pendingSave = false;
      if (canSave.value) void save();
    }
  }
}

function retrySave() {
  if (saveState.value === "error") void save();
}

watch(
  [draftTitle, draftContent],
  () => {
    if (suppressHistory) return;
    noteHistory.record(historySnapshot(), { coalesceKey: currentCaret().field });
  },
  { flush: "sync" },
);

watch([draftTitle, draftContent], () => {
  if (suppressAutoSave) return;
  if (!hasTitle.value) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = undefined;
    saveState.value = "idle";
    return;
  }
  if (!canSave.value) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveState.value = "pending";
  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    void save();
  }, SAVE_DELAY_MS);
});

async function requestDelete() {
  await flushSave();
  const note = detail.value;
  if (!note) return;
  askConfirm(
    "删除笔记",
    "删除后可在回收站恢复。",
    async () => {
      try {
        await commands.deleteNote(note.note.id);
        detail.value = null;
        selectedId.value = null;
        editing.value = false;
        saveState.value = "idle";
        await load(true);
        showToast("已移入回收站");
      } catch (e) {
        showToast(`删除失败：${e}`, "error");
      }
    },
    true,
  );
}

async function toggleFavorite() {
  if (!detail.value) return;
  const next = !detail.value.note.is_favorite;
  try {
    await commands.batchToggleNoteFavorite([detail.value.note.id]);
    detail.value.note.is_favorite = next;
    await load(true);
  } catch (e) {
    showToast(`切换收藏失败：${e}`, "error");
  }
}

// —— 引用选择器 / 光标插入 ——
const pickerOpen = ref(false);
let pickerCaret = 0;

async function openPicker() {
  if (!editing.value) return;
  if (editView.value === "preview") {
    setEditView(splitAvailable.value ? "split" : "edit");
    await nextTick();
  }
  pickerCaret = textareaEl.value?.selectionStart ?? draftContent.value.length;
  pickerOpen.value = true;
}

function scrollTextareaToCaret(textarea: HTMLTextAreaElement, caret: number): void {
  const line = draftContent.value.slice(0, caret).split("\n").length - 1;
  const cssLineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight);
  const lineHeight = Number.isFinite(cssLineHeight) ? cssLineHeight : 22;
  markProgrammaticScroll("source");
  textarea.scrollTop = Math.max(0, line * lineHeight + lineHeight + 16 - textarea.clientHeight);
}

/**
 * 源码区行操作（对齐 dnote）：Ctrl/Cmd+D 删当前行、Alt+↑/↓ 上下移动当前行。
 * 只认 textarea 焦点；判定用 e.code；组字中放行（IME 确认键不是命令）。两键都进撤销栈。
 */
function onSourceLineKeydown(e: KeyboardEvent): void {
  if (e.isComposing || e.keyCode === 229) return;
  const textarea = textareaEl.value;
  if (!textarea || !editing.value || e.target !== textarea) return;

  const isDelete = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyD";
  const isMove =
    e.altKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.shiftKey &&
    (e.code === "ArrowUp" || e.code === "ArrowDown");
  if (!isDelete && !isMove) return;
  if (shortcutOverlayGuard(e) !== "run") return;
  e.preventDefault();
  e.stopPropagation();

  const text = textarea.value;
  const selStart = textarea.selectionStart ?? 0;
  const selEnd = textarea.selectionEnd ?? 0;
  const range = selectionLines(text, selStart, selEnd);

  if (isDelete) {
    const line = range?.first ?? caretLine(text, selStart).index;
    const { start, end, caret } = deleteLines(text, line, range?.last ?? line);
    const next = `${text.slice(0, start)}${text.slice(end)}`;
    if (next === text) return;
    setDraftWithHistory(next, { field: "content", start: caret, end: caret });
    void nextTick(() => {
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(caret, caret);
      scrollTextareaToCaret(textarea, caret);
    });
    return;
  }

  const delta = e.code === "ArrowUp" ? -1 : 1;
  const parts = text.split("\n");
  const first = range?.first ?? caretLine(text, selStart).index;
  const last = range?.last ?? first;
  const moved = moveLines(parts, first, last, delta);
  if (moved === null) return; // 顶到首 / 底：已 preventDefault，挡平台窗口级操作
  // 选区按「相邻行 + 其换行」平移（换行跟着那一行一起被搬走）
  const neighbourLength = delta < 0 ? parts[first - 1].length + 1 : parts[last + 1].length + 1;
  const shift = delta < 0 ? -neighbourLength : neighbourLength;
  const nextStart = selStart + shift;
  const nextEnd = selEnd + shift;
  setDraftWithHistory(moved.join("\n"), {
    field: "content",
    start: nextStart,
    end: nextEnd,
  });
  void nextTick(() => {
    textarea.focus({ preventScroll: true });
    textarea.setSelectionRange(nextStart, nextEnd);
    scrollTextareaToCaret(textarea, nextEnd);
  });
}

function findInsertedCard(
  preview: HTMLElement,
  item: NotePickerItem,
  caret: number,
): HTMLElement | null {
  const token = `[[paim:${item.kind}:${item.id}`;
  let occurrence = 0;
  let cursor = 0;
  while (cursor < caret) {
    const found = draftContent.value.indexOf(token, cursor);
    if (found < 0 || found >= caret) break;
    occurrence += 1;
    cursor = found + token.length;
  }

  const selector =
    item.kind === "image"
      ? `[data-note-open-image="${item.id}"]`
      : `[data-note-open-prompt="${item.id}"]`;
  const buttons = preview.querySelectorAll<HTMLElement>(selector);
  const index = Math.min(buttons.length - 1, Math.max(0, occurrence - 1));
  return buttons[index]?.closest<HTMLElement>(".note-image-card, .note-prompt-card") ?? null;
}

function scrollPreviewToInsertedRef(picked: NotePickerItem[], caret: number): void {
  const preview = detailEl.value?.querySelector<HTMLElement>("[data-note-preview]");
  if (!preview || picked.length === 0) return;

  const firstCard = findInsertedCard(preview, picked[0], caret);
  const lastCard = findInsertedCard(preview, picked[picked.length - 1], caret);
  if (!firstCard || !lastCard) return;

  const alignToBottom = () => {
    const previewRect = preview.getBoundingClientRect();
    const lastRect = lastCard.getBoundingClientRect();
    markProgrammaticScroll("preview");
    preview.scrollTop += lastRect.bottom - previewRect.bottom + 16;
  };
  alignToBottom();

  const cards = Array.from(
    preview.querySelectorAll<HTMLElement>(".note-image-card, .note-prompt-card"),
  );
  const start = cards.indexOf(firstCard);
  const end = cards.indexOf(lastCard);
  if (start < 0 || end < start) return;
  for (const card of cards.slice(start, end + 1)) {
    for (const img of card.querySelectorAll("img")) {
      if (!img.complete) img.addEventListener("load", alignToBottom, { once: true });
    }
  }
}

async function onPickerConfirm(picked: NotePickerItem[]) {
  pickerOpen.value = false;
  if (picked.length === 0) return;
  const block = buildNoteRefBlock(picked);
  const result = insertNoteRefBlockAtCursor(draftContent.value, block, pickerCaret);
  setDraftWithHistory(result.text, { field: "content", start: result.caret, end: result.caret });
  for (const item of picked) {
    if (item.kind === "image" && item.relative_path) {
      draftImageRefs.value[item.id] = {
        id: item.id,
        src: relativePathToAssetUrl(dataDir.value, item.relative_path),
        file_name: item.file_name ?? item.id,
        is_deleted: false,
      };
    } else if (item.kind === "prompt") {
      draftPromptRefs.value[item.id] = {
        id: item.id,
        title: item.title ?? item.id,
        content: item.content ?? "",
        is_deleted: false,
      };
    }
  }
  if (editView.value === "preview") {
    setEditView(splitAvailable.value ? "split" : "edit");
  }
  await nextTick();
  requestAnimationFrame(() => {
    const textarea = textareaEl.value;
    if (textarea) {
      textarea.focus();
      textarea.setSelectionRange(result.caret, result.caret);
      scrollTextareaToCaret(textarea, result.caret);
    }
    scrollPreviewToInsertedRef(picked, result.caret);
  });
}

function onReorderRef({ from, to }: { from: number; to: number }) {
  if (!editing.value) return;
  const next = reorderNoteRefs(draftContent.value, from, to);
  if (next !== draftContent.value) setDraftWithHistory(next);
}

async function onSelectRef({ index }: { index: number }) {
  if (!editing.value || editView.value !== "split") return;
  const ref = getNoteRefOccurrences(draftContent.value)[index];
  if (!ref) return;
  await nextTick();
  const textarea = textareaEl.value;
  if (!textarea) return;
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(ref.start, ref.end);
  scrollTextareaToCaret(textarea, ref.end);
}

let previewLocateSeq = 0;
let previewLocatedTimer: ReturnType<typeof setTimeout> | undefined;
let sourceLineLocatedTimer: ReturnType<typeof setTimeout> | undefined;

function previewLeafBlocks(preview: HTMLElement): HTMLElement[] {
  return Array.from(preview.querySelectorAll<HTMLElement>("[data-source-line]")).filter((el) => {
    if (el.querySelector("[data-source-line]")) return false;
    const start = Number(el.dataset.sourceLine);
    return Number.isInteger(start) && start >= 1;
  });
}

function flashPreviewBlock(block: HTMLElement): void {
  block.classList.add("is-preview-located");
  clearTimeout(previewLocatedTimer);
  previewLocatedTimer = setTimeout(() => block.classList.remove("is-preview-located"), 1200);
}

/// 分栏：点击源码任意行 → 预览对应块短暂描边（引用占位符仍走卡片定位）。
function onSourceClick(): void {
  if (!editing.value || editView.value !== "split") return;
  const textarea = textareaEl.value;
  if (!textarea) return;
  const start = textarea.selectionStart ?? 0;
  // 拖选 / 双击选词 / 三击选行时选区非收起，不当作定位点击
  if (start !== (textarea.selectionEnd ?? 0)) return;
  const ref = findNoteRefAtOffset(draftContent.value, start);
  if (ref) {
    void locatePreviewRef(ref);
    return;
  }
  void locatePreviewLine(caretLine(draftContent.value, start).index + 1);
}

async function locatePreviewRef(ref: NoteRefOccurrence): Promise<void> {
  const preview = detailEl.value?.querySelector<HTMLElement>("[data-note-preview]");
  const card = preview?.querySelector<HTMLElement>(`[data-note-ref-index="${ref.index}"]`);
  if (!preview || !card) return;
  const seq = ++previewLocateSeq;
  const top =
    preview.scrollTop +
    card.getBoundingClientRect().top -
    preview.getBoundingClientRect().top -
    preview.clientHeight / 3;
  await runWithScrollSyncSuppressed("preview", () =>
    scrollElementToAsync(preview, { top: Math.max(0, top), behavior: scrollBehavior() }),
  );
  // 快速连点时丢弃被中断的过期回调
  if (seq !== previewLocateSeq) return;
  flashPreviewBlock(card);
  const label =
    ref.kind === "image"
      ? (imageRefs.value[ref.id]?.file_name ?? ref.id)
      : (promptRefs.value[ref.id]?.title ?? ref.id);
  jumpStatus.value = `已在预览中定位：${label}`;
}

async function locatePreviewLine(line: number): Promise<void> {
  const preview = detailEl.value?.querySelector<HTMLElement>("[data-note-preview]");
  if (!preview) return;
  const blocks = previewLeafBlocks(preview);
  const spans = blocks.map((el) => {
    const startLine = Number(el.dataset.sourceLine);
    const rawEnd = Number(el.dataset.sourceEndLine ?? el.dataset.sourceLine);
    return {
      startLine,
      endLine: Number.isInteger(rawEnd) && rawEnd >= startLine ? rawEnd : startLine,
    };
  });
  const index = findPreviewBlockForLine(spans, line);
  if (index < 0) return;
  const block = blocks[index];
  const seq = ++previewLocateSeq;
  const previewRect = preview.getBoundingClientRect();
  const blockRect = block.getBoundingClientRect();
  const inView = blockRect.top >= previewRect.top && blockRect.bottom <= previewRect.bottom;
  if (!inView) {
    const top = preview.scrollTop + blockRect.top - previewRect.top - preview.clientHeight / 3;
    await runWithScrollSyncSuppressed("preview", () =>
      scrollElementToAsync(preview, { top: Math.max(0, top), behavior: scrollBehavior() }),
    );
    // 快速连点时丢弃被中断的过期回调
    if (seq !== previewLocateSeq) return;
  }
  flashPreviewBlock(block);
  jumpStatus.value = `已在预览中定位：第 ${line} 行`;
}

/// 预览点击任意块 → 源码对应行短暂高亮并滚到可见；不改选区、不抢焦点、不联动预览。
function onSelectLine({ line }: { line: number }): void {
  if (!editing.value || editView.value !== "split") return;
  const textarea = textareaEl.value;
  const highlight = textarea?.parentElement?.querySelector<HTMLElement>(
    "[data-note-source-highlight]",
  );
  if (!textarea || !highlight) return;
  clearSourceLineLocated();
  const target = highlight.querySelector<HTMLElement>(`.note-source-line[data-line="${line}"]`);
  if (!target) return;
  target.classList.add("is-source-line-located");
  sourceLineLocatedTimer = setTimeout(() => {
    target.classList.remove("is-source-line-located");
    sourceLineLocatedTimer = undefined;
  }, 1200);
  const rect = target.getBoundingClientRect();
  const taRect = textarea.getBoundingClientRect();
  const inView = rect.top >= taRect.top && rect.bottom <= taRect.bottom;
  if (!inView) {
    const contentTop = rect.top - taRect.top + textarea.scrollTop;
    const max = Math.max(0, textarea.scrollHeight - textarea.clientHeight);
    const top = Math.min(max, Math.max(0, contentTop - textarea.clientHeight / 3));
    markProgrammaticScroll("source");
    textarea.scrollTop = top;
  }
  jumpStatus.value = `已在源码中定位：第 ${line} 行`;
}

function clearSourceLineLocated(): void {
  if (sourceLineLocatedTimer) clearTimeout(sourceLineLocatedTimer);
  sourceLineLocatedTimer = undefined;
  const highlight = textareaEl.value?.parentElement?.querySelector<HTMLElement>(
    "[data-note-source-highlight]",
  );
  highlight
    ?.querySelectorAll<HTMLElement>(".note-source-line.is-source-line-located")
    .forEach((el) => el.classList.remove("is-source-line-located"));
}

// —— 分栏双向滚动同步：滚动任一栏 → 另一栏按内容位置跟随（普通行 / 空行 / 引用块都对齐）——

interface ScrollSyncCache {
  textarea: HTMLTextAreaElement;
  preview: HTMLElement;
  highlight: HTMLElement;
  content: string;
  sourceHeight: number;
  previewHeight: number;
  points: ScrollSyncPoint[];
}

interface SourceLineRect {
  top: number;
  bottom: number;
}

let scrollSyncCache: ScrollSyncCache | null = null;
let suppressSourceScrollSync = 0;
let suppressPreviewScrollSync = 0;
const SCROLL_SYNC_TOLERANCE = 1;

/// 程序化滚动一侧时抑制该侧后续滚动事件触发反向同步；返回释放函数。
function holdScrollSync(pane: "source" | "preview"): () => void {
  if (pane === "source") suppressSourceScrollSync += 1;
  else suppressPreviewScrollSync += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (pane === "source") suppressSourceScrollSync = Math.max(0, suppressSourceScrollSync - 1);
    else suppressPreviewScrollSync = Math.max(0, suppressPreviewScrollSync - 1);
  };
}

/// 瞬时程序化写 scrollTop：两帧后再释放抑制（滚动事件在帧内派发，早于 rAF 回调）。
function markProgrammaticScroll(pane: "source" | "preview"): void {
  const release = holdScrollSync(pane);
  requestAnimationFrame(() => requestAnimationFrame(release));
}

/// 平滑程序化滚动（搜索跳转 / 定位预览卡片）期间抑制反向同步，滚完后再释放。
async function runWithScrollSyncSuppressed<T>(
  pane: "source" | "preview",
  action: () => Promise<T>,
): Promise<T> {
  const release = holdScrollSync(pane);
  try {
    return await action();
  } finally {
    requestAnimationFrame(() => requestAnimationFrame(release));
  }
}

function collectSourceLineRects(highlight: HTMLElement): Map<number, SourceLineRect> {
  const base = highlight.getBoundingClientRect();
  const scroll = highlight.scrollTop;
  const out = new Map<number, SourceLineRect>();
  for (const el of highlight.querySelectorAll<HTMLElement>(".note-source-line")) {
    const line = Number(el.dataset.line);
    if (!Number.isInteger(line) || line < 1) continue;
    const rect = el.getBoundingClientRect();
    out.set(line, { top: rect.top - base.top + scroll, bottom: rect.bottom - base.top + scroll });
  }
  return out;
}

function collectPreviewScrollPairs(
  preview: HTMLElement,
  lines: Map<number, SourceLineRect>,
): ScrollSyncPair[] {
  const base = preview.getBoundingClientRect();
  const scroll = preview.scrollTop;
  // 只取叶子块，避免父块（ul / blockquote 等）与子块重复映射同一行区间
  const leaves = Array.from(preview.querySelectorAll<HTMLElement>("[data-source-line]")).filter(
    (el) => !el.querySelector("[data-source-line]"),
  );
  const pairs: ScrollSyncPair[] = [];
  for (const el of leaves) {
    const startLine = Number(el.dataset.sourceLine);
    const rawEnd = Number(el.dataset.sourceEndLine ?? el.dataset.sourceLine);
    if (!Number.isInteger(startLine) || startLine < 1) continue;
    const start = lines.get(startLine);
    if (!start) continue;
    const endLine = Number.isInteger(rawEnd) && rawEnd >= startLine ? rawEnd : startLine;
    const end = lines.get(endLine) ?? start;
    const rect = el.getBoundingClientRect();
    pairs.push({
      srcTop: start.top,
      srcBottom: end.bottom,
      previewTop: rect.top - base.top + scroll,
      previewBottom: rect.bottom - base.top + scroll,
    });
  }
  return pairs;
}

function getScrollSyncContext(): {
  textarea: HTMLTextAreaElement;
  preview: HTMLElement;
  highlight: HTMLElement;
} | null {
  if (!editing.value || editView.value !== "split") return null;
  const textarea = textareaEl.value;
  const preview = detailEl.value?.querySelector<HTMLElement>("[data-note-preview]");
  const highlight = textarea?.parentElement?.querySelector<HTMLElement>(
    "[data-note-source-highlight]",
  );
  if (!textarea || !preview || !highlight) return null;
  return { textarea, preview, highlight };
}

function getScrollSyncPoints(): {
  points: ScrollSyncPoint[];
  textarea: HTMLTextAreaElement;
  preview: HTMLElement;
} | null {
  const ctx = getScrollSyncContext();
  if (!ctx) return null;
  const { textarea, preview, highlight } = ctx;
  const content = draftContent.value;
  const sourceHeight = textarea.scrollHeight;
  const previewHeight = preview.scrollHeight;
  const cached = scrollSyncCache;
  if (
    cached &&
    cached.textarea === textarea &&
    cached.preview === preview &&
    cached.highlight === highlight &&
    cached.content === content &&
    cached.sourceHeight === sourceHeight &&
    cached.previewHeight === previewHeight
  ) {
    return cached.points.length ? { points: cached.points, textarea, preview } : null;
  }
  const lines = collectSourceLineRects(highlight);
  const pairs = collectPreviewScrollPairs(preview, lines);
  const points =
    pairs.length === 0
      ? []
      : buildScrollSyncPoints(
          pairs,
          Math.max(0, sourceHeight - textarea.clientHeight),
          Math.max(0, previewHeight - preview.clientHeight),
        );
  scrollSyncCache = { textarea, preview, highlight, content, sourceHeight, previewHeight, points };
  return points.length ? { points, textarea, preview } : null;
}

function syncPreviewFromSource(textarea: HTMLTextAreaElement): void {
  const ctx = getScrollSyncPoints();
  if (!ctx || ctx.textarea !== textarea) return;
  const { points, preview } = ctx;
  const previewMax = Math.max(0, preview.scrollHeight - preview.clientHeight);
  const target = Math.min(previewMax, Math.max(0, mapSourceToPreview(points, textarea.scrollTop)));
  if (Math.abs(preview.scrollTop - target) < SCROLL_SYNC_TOLERANCE) return;
  markProgrammaticScroll("preview");
  preview.scrollTop = target;
}

function syncSourceFromPreview(preview: HTMLElement): void {
  const ctx = getScrollSyncPoints();
  if (!ctx || ctx.preview !== preview) return;
  const { points, textarea } = ctx;
  const sourceMax = Math.max(0, textarea.scrollHeight - textarea.clientHeight);
  const target = Math.min(sourceMax, Math.max(0, mapPreviewToSource(points, preview.scrollTop)));
  if (Math.abs(textarea.scrollTop - target) < SCROLL_SYNC_TOLERANCE) return;
  markProgrammaticScroll("source");
  textarea.scrollTop = target;
}

function onPreviewScroll(event: Event): void {
  const preview = event.currentTarget as HTMLElement;
  if (suppressPreviewScrollSync > 0) return;
  // 拖拽排序时 NoteMarkdownView 会自动滚动预览，不联动源码
  if (preview.querySelector(".note-md.is-reordering")) return;
  syncSourceFromPreview(preview);
}

function onMissing(message: string) {
  showToast(message, "warning");
}

function openImageHeightPanel(request: NoteImageResizeRequest) {
  if (!editing.value) return;
  imageHeightPanel.value = {
    occurrence: request.occurrence,
    x: request.rect.x,
    y: request.rect.y,
    bottom: request.rect.bottom,
    height: getImageGroupHeight(draftContent.value, request.occurrence) ?? IMAGE_HEIGHT.default,
  };
}

function onImageHeightInput(event: Event) {
  const panel = imageHeightPanel.value;
  if (!panel) return;
  const value = Number((event.target as HTMLInputElement).value);
  const height = clampImageHeight(value);
  setDraftWithHistory(
    setImageGroupHeight(draftContent.value, panel.occurrence, height),
    null,
    `height:${panel.occurrence}`,
  );
  panel.height = height;
}

function resetImageHeight() {
  const panel = imageHeightPanel.value;
  if (!panel) return;
  setDraftWithHistory(setImageGroupHeight(draftContent.value, panel.occurrence, null));
  panel.height = IMAGE_HEIGHT.default;
}

/// 笔记详情的查看顺序 = 正文引用出现顺序（保留重复：同一引用出现多次就是多个查看位置）。
/// 从 draftContent 取，草稿中新插入但尚未落库的引用也能进入快照。
function noteRefOrder(kind: "image" | "prompt"): string[] {
  return getNoteRefOccurrences(draftContent.value)
    .filter((ref) => ref.kind === kind)
    .map((ref) => ref.id);
}

function openImage(id: string) {
  void nested.openNested("image", id, noteRefOrder("image"));
}

/// 双击预览图像进全屏：以正文图像引用顺序为快照（保留重复），起始位置用双击那张的 occurrence。
/// src 留空由查看器按 id 惰性解析，与详情弹窗 openFullscreen 同口径；不经详情弹窗。
async function openImageFullscreenFromNote(payload: { id: string; index: number }) {
  const order = noteRefOrder("image");
  const items = order.map((id) => ({
    id,
    src: "",
    name: imageRefs.value[id]?.file_name ?? null,
    tags: null,
  }));
  try {
    await commands.openImageFullscreen({ items, index: payload.index });
  } catch (e) {
    showToast(`打开全屏查看失败：${e}`, "error");
  }
}

function openPrompt(id: string) {
  void nested.openNested("prompt", id, noteRefOrder("prompt"));
}

// —— 渲染映射 ——
// 保存前草稿里新插入的引用还没有 detail 投影，单独缓存选择器带回的渲染字段。
const draftImageRefs = ref<Record<string, NoteImageRenderRef>>({});
const draftPromptRefs = ref<Record<string, NotePromptRenderRef>>({});

function clearDraftRefs() {
  draftImageRefs.value = {};
  draftPromptRefs.value = {};
}

const imageRefs = computed<Record<string, NoteImageRenderRef>>(() => {
  const out: Record<string, NoteImageRenderRef> = {};
  const dir = dataDir.value;
  for (const ref of detail.value?.images ?? []) {
    out[ref.source_id] = {
      id: ref.id,
      src:
        !ref.is_deleted && dir && ref.relative_path
          ? relativePathToAssetUrl(dir, ref.relative_path)
          : "",
      file_name: ref.file_name,
      is_deleted: ref.is_deleted,
    };
  }
  Object.assign(out, draftImageRefs.value);
  return out;
});

const promptRefs = computed<Record<string, NotePromptRenderRef>>(() => {
  const out: Record<string, NotePromptRenderRef> = {};
  for (const ref of detail.value?.prompts ?? []) {
    out[ref.source_id] = {
      id: ref.id,
      title: ref.title,
      content: ref.content,
      is_deleted: ref.is_deleted,
    };
  }
  Object.assign(out, draftPromptRefs.value);
  return out;
});

function cardThumb(note: NoteCard): string {
  return note.first_image_thumbnail_path && dataDir.value
    ? relativePathToAssetUrl(dataDir.value, note.first_image_thumbnail_path)
    : "";
}

// —— 批量选择 ——
const batch = useBatchSelection(
  () => items.value,
  (index) => {
    const item = items.value[index];
    if (item) selectNote(item);
  },
  async () => commands.listNoteIds(buildQuery(0)),
);

function selectPreviewText(preview: HTMLElement): void {
  if (!preview.textContent?.trim()) return;
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(preview);
  selection.removeAllRanges();
  selection.addRange(range);
}

function onHistoryKeydown(e: KeyboardEvent): boolean {
  if (!editing.value || !(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing) return false;
  const isUndo = e.code === "KeyZ" && !e.shiftKey;
  const isRedo = e.code === "KeyY" || (e.code === "KeyZ" && e.shiftKey);
  if (!isUndo && !isRedo) return false;
  if (e.target !== titleEl.value && e.target !== textareaEl.value) return false;
  if (shortcutOverlayGuard(e) !== "run") return false;

  e.preventDefault();
  e.stopPropagation();
  const snapshot = isUndo ? noteHistory.undo() : noteHistory.redo();
  if (snapshot) applyHistorySnapshot(snapshot);
  return true;
}

function onPageKeydown(e: KeyboardEvent) {
  if (onHistoryKeydown(e)) return;
  if (
    (e.ctrlKey || e.metaKey) &&
    e.code === "KeyF" &&
    !e.altKey &&
    !e.shiftKey &&
    !e.repeat &&
    !e.isComposing
  ) {
    if (shortcutOverlayGuard(e) !== "run") return;
    e.preventDefault();
    e.stopPropagation();
    openSearchPanel();
    return;
  }
  if (!(e.ctrlKey || e.metaKey) || e.code !== "KeyA") return;
  if (e.altKey || e.shiftKey || e.repeat || e.isComposing) return;
  if (shortcutOverlayGuard(e) !== "run") return;
  if (isTextEditingTarget(e.target)) return;

  const target = e.target instanceof Element ? e.target : null;
  const preview = target?.closest<HTMLElement>("[data-note-preview]");
  if (preview) {
    e.preventDefault();
    selectPreviewText(preview);
    return;
  }
  if (total.value === 0) return;
  e.preventDefault();
  void batch.batchSelectAll();
}

/// 结果页里合并提示词：原两条进回收站、新条已建；笔记页没有列表缓存要重拉，收起全部层并提示。
function onSimilarMerged() {
  nested.closeAll();
  showToast("已合并为 1 条提示词", "success");
}

onActivated(() => document.addEventListener("keydown", onPageKeydown));
onDeactivated(() => {
  document.removeEventListener("keydown", onPageKeydown);
  nested.closeAll();
});

// 全局 Ctrl+P/I/N 会立即切页；离开前先把 600ms 防抖草稿落库。
onBeforeRouteLeave(async () => {
  await flushSave();
  return true;
});

async function onBatchFavorite() {
  const ids = Array.from(batch.selectedIds.value);
  if (ids.length === 0) return;
  try {
    await commands.batchToggleNoteFavorite(ids);
    batch.exitBatch();
    await load(true);
  } catch (e) {
    showToast(`批量收藏失败：${e}`, "error");
  }
}

function onBatchDelete() {
  const ids = Array.from(batch.selectedIds.value);
  if (ids.length === 0) return;
  const deletingCurrent = selectedId.value !== null && ids.includes(selectedId.value);
  askConfirm(
    "删除笔记",
    `将选中的 ${ids.length} 条笔记移到笔记回收站，可在回收站恢复。`,
    async () => {
      try {
        if (deletingCurrent) await flushSave();
        const deleted = await commands.batchDeleteNotes(ids);
        if (deletingCurrent) {
          detail.value = null;
          selectedId.value = null;
          editing.value = false;
          imageHeightPanel.value = null;
          saveState.value = "idle";
        }
        batch.exitBatch();
        await load(true);
        showToast(
          deleted > 0 ? `已删除 ${deleted} 条笔记` : "没有可删除的笔记",
          deleted > 0 ? "success" : "info",
        );
      } catch (e) {
        showToast(`批量删除失败：${e}`, "error");
      }
    },
    true,
  );
}

// —— 回收站 ——
const trashOpen = ref(false);
const trashed = ref<NoteCard[]>([]);

async function openTrash() {
  try {
    trashed.value = await commands.listTrashedNotes();
    trashOpen.value = true;
  } catch (e) {
    showToast(`加载回收站失败：${e}`, "error");
  }
}

async function refreshTrash() {
  trashed.value = await commands.listTrashedNotes();
}

async function restoreOne(note: NoteCard) {
  try {
    await commands.restoreNote(note.id);
    await refreshTrash();
    await load(true);
  } catch (e) {
    showToast(`恢复失败：${e}`, "error");
  }
}

function purgeOne(note: NoteCard) {
  askConfirm(
    "彻底删除",
    "彻底删除后不可恢复。",
    async () => {
      try {
        await commands.purgeNote(note.id);
        await refreshTrash();
      } catch (e) {
        showToast(`彻底删除失败：${e}`, "error");
      }
    },
    true,
  );
}

async function restoreAll() {
  try {
    await commands.restoreAllNotes();
    await refreshTrash();
    await load(true);
  } catch (e) {
    showToast(`全部恢复失败：${e}`, "error");
  }
}

function emptyTrashConfirm() {
  askConfirm(
    "清空回收站",
    "全部彻底删除，不可恢复。",
    async () => {
      try {
        await commands.emptyNoteTrash();
        await refreshTrash();
      } catch (e) {
        showToast(`清空回收站失败：${e}`, "error");
      }
    },
    true,
  );
}

usePageStaleReload("notes", () => {
  void load(true);
});

onMounted(async () => {
  try {
    dataDir.value = await commands.getDataDir();
  } catch {
    dataDir.value = "";
  }
  if (typeof ResizeObserver !== "undefined" && detailEl.value) {
    detailResizeObserver = new ResizeObserver(([entry]) => {
      updateSplitAvailability(entry?.contentRect.width ?? detailEl.value?.clientWidth ?? 0);
    });
    detailResizeObserver.observe(detailEl.value);
    updateSplitAvailability(detailEl.value.clientWidth);
  }
  await load(true);
});

onUnmounted(() => {
  clearSearchHighlight();
  if (previewLocatedTimer) clearTimeout(previewLocatedTimer);
  if (sourceLineLocatedTimer) clearTimeout(sourceLineLocatedTimer);
  void flushSave();
  if (saveTimer) clearTimeout(saveTimer);
  detailResizeObserver?.disconnect();
  document.removeEventListener("keydown", onPageKeydown);
});
</script>

<template>
  <section class="flex h-full flex-col overflow-hidden px-6 pt-3 pb-4">
    <div
      role="toolbar"
      aria-label="笔记工具栏"
      class="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 pb-4"
    >
      <button
        type="button"
        class="flex h-9 items-center gap-2 rounded-lg border border-gray-600 px-3 text-sm text-gray-200 transition-colors hover:bg-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-900"
        title="搜索笔记标题或正文 (Ctrl+F)"
        aria-label="搜索笔记标题或正文"
        aria-keyshortcuts="Control+F Meta+F"
        @click="openSearchPanel"
      >
        <svg
          viewBox="0 0 24 24"
          class="h-4 w-4 shrink-0"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" />
          <path stroke-linecap="round" d="m16.5 16.5 4 4" />
        </svg>
        搜索笔记标题或正文 · 共 {{ total }} 条笔记
      </button>
      <button
        type="button"
        class="h-9 rounded-lg border border-gray-600 px-3 text-sm text-gray-200 transition-colors hover:bg-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-900"
        title="笔记回收站"
        @click="openTrash"
      >
        笔记回收站
      </button>
    </div>

    <div class="flex min-h-0 flex-1 overflow-hidden rounded-lg border border-gray-700 bg-gray-800">
      <aside
        aria-label="笔记列表"
        :class="[
          'relative flex shrink-0 flex-col border-r border-gray-700 transition-[inline-size] duration-[120ms] motion-reduce:transition-none',
          listCollapsed ? 'w-16' : 'w-[clamp(260px,22vw,340px)]',
        ]"
      >
        <div
          role="toolbar"
          aria-label="笔记列表工具栏"
          class="flex h-9 shrink-0 items-center justify-center gap-1 border-b border-gray-700"
          :class="listCollapsed ? 'px-1' : 'justify-between px-2'"
        >
          <SortGroup
            v-if="!listCollapsed"
            size="sm"
            :model-value="sortBy"
            :options="SORT_OPTIONS"
            :desc="sortDesc"
            select-label="笔记排序"
            @update:model-value="setSortBy"
            @toggle-order="toggleSortDesc"
          />
          <button
            type="button"
            class="flex h-7 w-7 items-center justify-center rounded text-gray-400 transition-colors hover:bg-gray-700 hover:text-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            :aria-label="listCollapsed ? '展开笔记列表' : '收起笔记列表'"
            :aria-expanded="!listCollapsed"
            aria-controls="note-list-scroll"
            @click="toggleListCollapsed"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              class="h-4 w-4 transition-transform duration-[120ms] motion-reduce:transition-none"
              :class="listCollapsed ? 'rotate-180' : ''"
              aria-hidden="true"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="M15 18l-6-6 6-6" />
            </svg>
          </button>
        </div>

        <div
          id="note-list-scroll"
          ref="listEl"
          class="note-scroll min-h-0 flex-1 overflow-y-auto pb-16"
          role="list"
          aria-keyshortcuts="Control+A Meta+A"
          @scroll="onListScroll"
        >
          <div v-if="loading && items.length === 0" class="divide-y divide-gray-700/60">
            <div v-for="n in 5" :key="n" class="flex gap-3 px-4 py-3">
              <div class="h-10 w-10 shrink-0 animate-pulse rounded-md bg-gray-700/70"></div>
              <div class="min-w-0 flex-1 space-y-2">
                <div class="h-3 w-2/3 animate-pulse rounded bg-gray-700/70"></div>
                <div class="h-2.5 w-full animate-pulse rounded bg-gray-700/50"></div>
                <div class="h-2.5 w-1/2 animate-pulse rounded bg-gray-700/50"></div>
              </div>
            </div>
          </div>

          <div
            v-else-if="items.length === 0"
            class="flex flex-col items-center gap-3 px-6 py-12 text-center"
          >
            <div
              class="flex h-12 w-12 items-center justify-center rounded-xl border border-dashed border-gray-600 text-gray-500"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                class="h-6 w-6"
                aria-hidden="true"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  d="M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h5"
                />
              </svg>
            </div>
            <div>
              <p class="text-sm text-gray-300">还没有笔记</p>
              <p class="mt-1 text-xs text-gray-400">点击列表底部 + 新建</p>
            </div>
          </div>

          <template v-else>
            <div
              v-for="(note, index) in items"
              :key="note.id"
              role="listitem"
              tabindex="0"
              class="group relative flex cursor-pointer border-b border-gray-700/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
              :class="[
                listCollapsed ? 'justify-center px-2 py-2' : 'gap-3 px-3 py-3',
                selectedId === note.id ? 'bg-gray-700/60' : 'hover:bg-gray-700/40',
              ]"
              :aria-current="selectedId === note.id ? 'true' : undefined"
              @click="batch.onCardClick($event, index, note.id)"
              @mousedown="batch.onCardMouseDown"
              @keydown.enter.self="selectNote(note)"
              @keydown.space.prevent.self="selectNote(note)"
            >
              <span
                v-if="selectedId === note.id"
                class="absolute inset-y-0 left-0 w-0.5 bg-blue-500"
                aria-hidden="true"
              ></span>
              <input
                v-if="!listCollapsed"
                type="checkbox"
                class="mt-1.5 h-4 w-4 shrink-0 cursor-pointer accent-blue-500 transition-opacity"
                :class="
                  batch.batchOpen.value
                    ? 'opacity-100'
                    : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                "
                :checked="batch.isSelected(note.id)"
                :aria-label="`选择笔记 ${noteDisplayTitle(note)}`"
                @click.stop="batch.onCheckSelect(index, note.id)"
              />
              <img
                v-if="cardThumb(note)"
                :src="cardThumb(note)"
                alt=""
                :title="listCollapsed ? noteDisplayTitle(note) : undefined"
                class="h-10 w-10 shrink-0 rounded-md border border-gray-700 object-cover"
                decoding="async"
              />
              <div
                v-else
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-gray-700 bg-gray-900/50 text-gray-500"
                :title="listCollapsed ? noteDisplayTitle(note) : undefined"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  class="h-5 w-5"
                  aria-hidden="true"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    d="M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h5"
                  />
                </svg>
              </div>
              <span v-if="listCollapsed" class="visually-hidden">
                {{ noteDisplayTitle(note) }}
              </span>
              <div v-if="!listCollapsed" class="min-w-0 flex-1">
                <div class="flex items-center gap-1">
                  <span class="truncate text-[length:var(--fs-12)] font-medium text-gray-100">
                    {{ noteDisplayTitle(note) }}
                  </span>
                  <span
                    v-if="note.is_favorite"
                    role="img"
                    aria-label="已收藏"
                    class="shrink-0 text-amber-400"
                  >
                    ★
                  </span>
                </div>
                <!-- 第二行暂时留空，后续用于标签。 -->
                <div class="min-h-4"></div>
              </div>
            </div>
            <div v-if="loadingMore" class="px-4 py-3 text-center text-xs text-gray-500">
              加载中...
            </div>
          </template>
        </div>

        <BatchActionBar
          v-if="!listCollapsed"
          :open="batch.batchOpen.value"
          :count="batch.selectedIds.value.size"
          :buttons="['selectAll', 'invert', 'favorite', 'delete', 'cancel']"
          @select-all="batch.batchSelectAll"
          @invert="batch.batchInvert"
          @favorite="onBatchFavorite"
          @delete="onBatchDelete"
          @cancel="batch.exitBatch"
        />

        <div
          class="pointer-events-none absolute inset-x-0 z-10 flex justify-center"
          :class="batch.batchOpen.value ? 'bottom-20' : 'bottom-4'"
        >
          <button
            type="button"
            class="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-blue-600/80 text-white shadow-lg backdrop-blur-sm transition-[background-color,box-shadow,scale] hover:bg-blue-600 hover:shadow-xl active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-800 motion-reduce:transition-none"
            aria-label="新建笔记"
            title="新建笔记"
            @click="startNew"
          >
            <svg viewBox="0 0 24 24" fill="none" class="h-4 w-4" aria-hidden="true">
              <path
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                d="M12 5v14M5 12h14"
              />
            </svg>
          </button>
        </div>
      </aside>

      <main
        ref="detailEl"
        role="region"
        aria-label="笔记详情"
        class="flex min-w-0 flex-1 flex-col overflow-hidden bg-gray-800"
      >
        <template v-if="editing || detail">
          <header class="flex h-14 shrink-0 items-center gap-2 border-b border-gray-700 px-8">
            <input
              v-if="editing"
              ref="titleEl"
              v-model="draftTitle"
              type="text"
              class="h-9 min-w-0 flex-1 rounded-lg border bg-gray-900/40 px-3 text-[length:calc(var(--fs-detail)*1.15)] font-medium text-gray-100 placeholder-gray-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              :class="titleInputInvalid ? 'border-red-500/70' : 'border-gray-600'"
              placeholder="标题"
              aria-label="笔记标题"
              :aria-invalid="titleInputInvalid"
              aria-describedby="note-save-status"
              @blur="titleTouched = true"
            />
            <div
              role="toolbar"
              aria-label="笔记操作"
              aria-controls="note-detail-body"
              focusgroup="toolbar wrap"
              class="flex shrink-0 items-center gap-1"
            >
              <div
                role="group"
                aria-label="编辑视图"
                class="inline-flex rounded-md border border-gray-700 bg-gray-800 p-0.5"
              >
                <button
                  type="button"
                  class="rounded px-2 py-1 text-xs font-medium transition-colors"
                  :class="
                    editView === 'edit'
                      ? 'bg-gray-600 text-white ring-1 ring-inset ring-gray-500/70'
                      : 'text-gray-400 hover:text-gray-200'
                  "
                  :aria-pressed="editView === 'edit'"
                  title="仅显示源码"
                  @click="setEditView('edit', true)"
                >
                  源码
                </button>
                <button
                  type="button"
                  class="rounded px-2 py-1 text-xs font-medium transition-colors"
                  :class="[
                    editView === 'split'
                      ? 'bg-gray-600 text-white ring-1 ring-inset ring-gray-500/70'
                      : 'text-gray-400 hover:text-gray-200',
                    splitAvailable ? '' : 'cursor-not-allowed opacity-40',
                  ]"
                  :aria-pressed="editView === 'split'"
                  :aria-disabled="!splitAvailable"
                  :title="splitAvailable ? '左右对照' : '窗口太窄，无法并排预览'"
                  @click="setEditView('split', true)"
                >
                  分栏
                </button>
                <button
                  type="button"
                  class="rounded px-2 py-1 text-xs font-medium transition-colors"
                  :class="
                    editView === 'preview'
                      ? 'bg-gray-600 text-white ring-1 ring-inset ring-gray-500/70'
                      : 'text-gray-400 hover:text-gray-200'
                  "
                  :aria-pressed="editView === 'preview'"
                  title="仅显示预览"
                  @click="setEditView('preview', true)"
                >
                  预览
                </button>
              </div>

              <span
                role="separator"
                aria-orientation="vertical"
                class="h-5 border-l border-gray-700"
              ></span>

              <button
                type="button"
                class="flex h-9 w-9 items-center justify-center rounded-md text-gray-300 transition-colors hover:bg-gray-700 hover:text-gray-100"
                title="添加引用"
                aria-label="添加引用"
                @click="openPicker"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  class="h-4 w-4"
                  aria-hidden="true"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"
                  />
                </svg>
              </button>

              <span
                role="separator"
                aria-orientation="vertical"
                class="h-5 border-l border-gray-700"
              ></span>

              <button
                type="button"
                class="flex h-9 w-9 items-center justify-center rounded-md transition-colors"
                :class="
                  detail?.note.is_favorite
                    ? 'text-amber-300 hover:bg-amber-500/10'
                    : 'text-gray-300 hover:bg-gray-700 hover:text-gray-100'
                "
                aria-label="收藏"
                :aria-pressed="detail?.note.is_favorite ?? false"
                title="收藏"
                @click="toggleFavorite"
              >
                <svg
                  viewBox="0 0 24 24"
                  :fill="detail?.note.is_favorite ? 'currentColor' : 'none'"
                  :stroke="detail?.note.is_favorite ? 'none' : 'currentColor'"
                  stroke-width="1.5"
                  class="h-4 w-4"
                  aria-hidden="true"
                >
                  <path
                    d="M12 2l2.9 6.26 6.86.78-5.1 4.66 1.36 6.77L12 17.27l-6.02 3.2 1.36-6.77-5.1-4.66 6.86-.78L12 2z"
                  />
                </svg>
              </button>

              <button
                type="button"
                class="flex h-9 w-9 items-center justify-center rounded-md text-red-400 transition-colors hover:bg-red-500/10"
                title="删除"
                aria-label="删除笔记"
                @click="requestDelete"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  class="h-4 w-4"
                  aria-hidden="true"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6h14z"
                  />
                </svg>
              </button>
            </div>
          </header>

          <div
            id="note-detail-body"
            role="group"
            aria-label="正文区"
            class="min-h-0 flex-1 overflow-hidden"
          >
            <div v-if="detailLoading" class="note-scroll h-full overflow-y-auto">
              <div class="min-h-full w-full space-y-4 p-4">
                <div class="h-7 w-1/2 animate-pulse rounded bg-gray-700/70"></div>
                <div class="h-3 w-full animate-pulse rounded bg-gray-700/50"></div>
                <div class="h-3 w-11/12 animate-pulse rounded bg-gray-700/50"></div>
                <div class="h-3 w-4/5 animate-pulse rounded bg-gray-700/50"></div>
              </div>
            </div>

            <template v-else-if="editing">
              <div v-if="editView === 'split'" class="grid h-full min-h-0 grid-cols-2">
                <div class="note-source-wrap h-full min-h-0 min-w-0 w-full">
                  <pre
                    data-note-source-highlight
                    class="note-source-highlight"
                    aria-hidden="true"
                    v-html="sourceHtml"
                  ></pre>
                  <textarea
                    ref="textareaEl"
                    v-model="draftContent"
                    data-note-source-input
                    class="note-source-input note-scroll focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
                    placeholder="Markdown 正文；用「添加引用」插入图像 / 提示词"
                    aria-label="笔记内容"
                    @scroll="onSourceScroll"
                    @keydown="onSourceLineKeydown"
                    @click="onSourceClick"
                  ></textarea>
                </div>
                <div
                  role="region"
                  aria-label="Markdown 预览"
                  data-note-preview
                  tabindex="0"
                  aria-keyshortcuts="Control+A Meta+A"
                  @scroll="onPreviewScroll"
                  class="note-scroll h-full min-h-0 min-w-0 w-full overflow-y-auto border-l border-gray-700 bg-transparent p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
                >
                  <NoteMarkdownView
                    :content="draftContent"
                    :images="imageRefs"
                    :prompts="promptRefs"
                    reorderable
                    source-linked
                    @open-image="openImage"
                    @open-fullscreen="openImageFullscreenFromNote"
                    @open-prompt="openPrompt"
                    @resize-image="openImageHeightPanel"
                    @reorder-ref="onReorderRef"
                    @select-ref="onSelectRef"
                    @select-line="onSelectLine"
                    @missing="onMissing"
                  />
                </div>
              </div>

              <div v-else-if="editView === 'edit'" class="note-source-wrap h-full min-h-0 w-full">
                <pre
                  data-note-source-highlight
                  class="note-source-highlight"
                  aria-hidden="true"
                  v-html="sourceHtml"
                ></pre>
                <textarea
                  ref="textareaEl"
                  v-model="draftContent"
                  data-note-source-input
                  class="note-source-input note-scroll focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
                  placeholder="Markdown 正文；用「添加引用」插入图像 / 提示词"
                  aria-label="笔记内容"
                  @scroll="onSourceScroll"
                  @keydown="onSourceLineKeydown"
                ></textarea>
              </div>

              <div
                v-else
                role="region"
                aria-label="Markdown 预览"
                data-note-preview
                tabindex="0"
                aria-keyshortcuts="Control+A Meta+A"
                class="note-scroll h-full min-h-0 w-full overflow-y-auto p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
              >
                <NoteMarkdownView
                  :content="draftContent"
                  :images="imageRefs"
                  :prompts="promptRefs"
                  reorderable
                  @open-image="openImage"
                  @open-fullscreen="openImageFullscreenFromNote"
                  @open-prompt="openPrompt"
                  @resize-image="openImageHeightPanel"
                  @reorder-ref="onReorderRef"
                  @missing="onMissing"
                />
              </div>
            </template>

            <div
              v-else-if="detail"
              role="region"
              aria-label="Markdown 预览"
              data-note-preview
              tabindex="0"
              aria-keyshortcuts="Control+A Meta+A"
              class="note-scroll h-full overflow-y-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
            >
              <div class="min-h-full w-full p-4">
                <NoteMarkdownView
                  :content="detail.note.content_md"
                  :images="imageRefs"
                  :prompts="promptRefs"
                  @open-image="openImage"
                  @open-fullscreen="openImageFullscreenFromNote"
                  @open-prompt="openPrompt"
                  @resize-image="openImageHeightPanel"
                  @missing="onMissing"
                />
              </div>
            </div>
          </div>

          <footer
            class="flex h-8 shrink-0 items-center justify-between border-t border-gray-700 px-8 text-xs"
          >
            <div
              id="note-save-status"
              role="status"
              aria-label="自动保存状态"
              aria-atomic="true"
              :aria-live="
                titleInvalid || saveState === 'saved' || saveState === 'error' ? 'polite' : 'off'
              "
              class="flex min-h-4 min-w-24 items-center gap-2"
            >
              <span
                v-if="statusText"
                :class="titleInvalid || saveState === 'error' ? 'text-red-400' : 'text-gray-500'"
              >
                {{ statusText }}
              </span>
            </div>
            <div class="flex items-center gap-2">
              <span v-if="detailMetaText" role="group" aria-label="笔记信息" class="text-gray-500">
                {{ detailMetaText }}
              </span>
              <button
                v-if="saveState === 'error' && !titleInvalid"
                type="button"
                class="rounded border border-red-700/60 px-1.5 py-0.5 text-red-300 hover:bg-red-900/40"
                @click="retrySave"
              >
                重试
              </button>
            </div>
          </footer>
        </template>

        <div v-else class="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <div
            class="flex h-12 w-12 items-center justify-center rounded-xl border border-dashed border-gray-600 text-gray-500"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              class="h-6 w-6"
              aria-hidden="true"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h5"
              />
            </svg>
          </div>
          <div>
            <p class="text-sm text-gray-300">选择一条笔记</p>
            <p class="mt-1 text-xs text-gray-400">
              或点击列表底部 + 新建，把图像、提示词和想法放在一起
            </p>
          </div>
        </div>
      </main>
    </div>

    <div
      v-if="editing && imageHeightPanel"
      role="group"
      aria-label="图像高度"
      class="fixed z-40 rounded-lg border border-white/10 bg-gray-900/85 p-3 shadow-xl backdrop-blur-sm"
      :style="imageHeightPanelStyle"
      @keydown.esc="imageHeightPanel = null"
    >
      <div class="flex items-center gap-2">
        <label
          :for="`note-image-height-${imageHeightPanel.occurrence}`"
          class="text-xs font-medium text-gray-300"
        >
          图像高度
        </label>
        <button
          type="button"
          class="ml-auto rounded px-1 text-xs text-gray-400 hover:text-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          @click="resetImageHeight"
        >
          重置为默认
        </button>
        <CloseButton
          class="h-6 w-6"
          aria-label="关闭图像高度面板"
          @click="imageHeightPanel = null"
        />
      </div>
      <div class="mt-2 flex items-center gap-2">
        <input
          :id="`note-image-height-${imageHeightPanel.occurrence}`"
          type="range"
          class="min-w-0 flex-1 accent-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          :min="IMAGE_HEIGHT.min"
          :max="IMAGE_HEIGHT.max"
          :step="IMAGE_HEIGHT.step"
          :value="imageHeightPanel.height"
          :aria-valuetext="`${imageHeightPanel.height} 像素`"
          @input="onImageHeightInput"
        />
        <output class="w-14 text-right text-xs tabular-nums text-gray-300">
          {{ imageHeightPanel.height }}px
        </output>
      </div>
    </div>

    <NoteReferencePicker
      :open="pickerOpen"
      @close="pickerOpen = false"
      @confirm="onPickerConfirm"
    />

    <TrashOverlay
      :open="trashOpen"
      title="笔记回收站"
      :items="trashed"
      @close="trashOpen = false"
      @restore-all="restoreAll"
      @empty="emptyTrashConfirm"
    >
      <template #default="{ item }">
        <MediaCard
          variant="trash"
          :item="item"
          :content="item.plain_text"
          :title="noteDisplayTitle(item)"
          :sub-title="item.deleted_at ? `删除于 ${formatLocalTime(item.deleted_at)}` : ''"
          :card-size="200"
          @restore="restoreOne(item)"
          @purge="purgeOne(item)"
        />
      </template>
    </TrashOverlay>

    <ConfirmDialog
      :open="confirmState.open"
      :title="confirmState.title"
      :message="confirmState.message"
      :danger="confirmState.danger"
      @confirm="runConfirm"
      @cancel="cancelConfirm"
    />

    <p role="status" aria-live="polite" class="visually-hidden">{{ jumpStatus }}</p>

    <NoteSearchPanel
      :open="searchPanelOpen"
      :sort-by="sortBy"
      :sort-desc="sortDesc"
      :total="total"
      @close="searchPanelOpen = false"
      @jump="(payload) => void jumpToSearchHit(payload)"
    />

    <NestedDetailSlots />

    <!-- 相似结果页：页面级全局单例（每页各自 provide nested 实例，故跟随本页生命周期）。
         笔记详情里点相似度入口打开；点结果在本页之上开详情，结果页保留在下面 -->
    <SimilarSearchModal
      v-if="nested.similar.value"
      :open="true"
      :source-kind="nested.similar.value.sourceKind"
      :source-id="nested.similar.value.sourceId"
      :source-name="nested.similar.value.sourceName"
      :source-text-kind="nested.similar.value.sourceTextKind"
      @close="nested.closeSimilar()"
      @open-image="(id) => nested.openNested('image', id)"
      @open-prompt="(id) => nested.openNested('prompt', id)"
      @merged="onSimilarMerged"
    />
  </section>
</template>

<style scoped>
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.note-scroll {
  scrollbar-width: thin;
  scrollbar-color: #4b5563 #1f2937;
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
}

.note-source-wrap {
  position: relative;
  overflow: hidden;
}

.note-source-highlight,
.note-source-input {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  margin: 0;
  border: 0;
  /* 左侧留 gutter 给物理行号；两层 padding 一致，软换行位置才与 textarea 对齐 */
  padding: 1rem 1rem 1rem 3.25rem;
  font-family: inherit;
  font-size: var(--fs-13);
  font-weight: 400;
  line-height: 1.75;
  letter-spacing: normal;
  tab-size: 4;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: normal;
  scrollbar-width: thin;
  scrollbar-color: #4b5563 #1f2937;
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
}

.note-source-highlight {
  z-index: 0;
  overflow: auto;
  color: #e5e7eb;
  background: transparent;
  pointer-events: none;
  scrollbar-color: transparent transparent;
}

/* 每个物理行是独立 block；软换行只增高本行，行号按 data-line（\n 计数）不增。 */
.note-source-highlight :deep(.note-source-line) {
  display: block;
  position: relative;
  min-height: 1.75em;
}

.note-source-highlight :deep(.note-source-line)::before {
  content: attr(data-line);
  position: absolute;
  left: -2.25rem;
  inline-size: 2rem;
  text-align: right;
  color: #6b7280;
  user-select: none;
}

/* 预览点击任意块定位到源码行：行底色 + 左侧蓝条 + 行号提亮，1200ms 后移除 */
.note-source-highlight :deep(.note-source-line.is-source-line-located) {
  background: rgb(96 165 250 / 0.18);
  box-shadow: inset 2px 0 0 #60a5fa;
}

.note-source-highlight :deep(.note-source-line.is-source-line-located)::before {
  color: #93c5fd;
}

.note-source-input {
  z-index: 1;
  inline-size: 100%;
  block-size: 100%;
  overflow: auto;
  resize: none;
  color: transparent;
  caret-color: #e5e7eb;
  background: transparent;
}

.note-source-input::placeholder {
  color: #6b7280;
}

.note-source-input::selection {
  color: transparent;
  background: rgb(59 130 246 / 0.35);
}

.note-source-wrap :deep(.note-source-ref) {
  border-radius: 4px;
}

.note-source-wrap :deep(.note-source-ref-image) {
  color: #93c5fd;
  background: rgb(59 130 246 / 0.16);
}

.note-source-wrap :deep(.note-source-ref-prompt) {
  color: #c4b5fd;
  background: rgb(168 85 247 / 0.16);
}

.note-source-wrap :deep(.note-source-ref-invalid) {
  color: #fca5a5;
  background: rgb(239 68 68 / 0.16);
  text-decoration: underline wavy #f87171;
  text-decoration-skip-ink: none;
  text-underline-offset: 3px;
}

@media (prefers-reduced-motion: reduce) {
  .note-scroll {
    scroll-behavior: auto;
  }
}
</style>
