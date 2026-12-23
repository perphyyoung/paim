<script setup lang="ts">
/**
 * 笔记 Markdown 阅读视图：渲染、引用详情入口、引用排序。
 * Markdown 是事实源；排序只 emit 新顺序，由 NotePage 重写源码。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { lineFromBlockClick } from "../noteScrollSync";
import {
  renderNoteMarkdown,
  type NoteImageRenderRef,
  type NoteImageResizeRequest,
  type NotePromptRenderRef,
} from "../noteRender";

const props = defineProps<{
  content: string;
  images: Record<string, NoteImageRenderRef>;
  prompts: Record<string, NotePromptRenderRef>;
  reorderable?: boolean;
  sourceLinked?: boolean;
}>();

const emit = defineEmits<{
  (e: "open-image", id: string): void;
  (e: "open-fullscreen", payload: { id: string; index: number }): void;
  (e: "open-prompt", id: string): void;
  (e: "resize-image", request: NoteImageResizeRequest): void;
  (e: "reorder-ref", payload: { from: number; to: number }): void;
  (e: "select-ref", payload: { index: number }): void;
  (e: "select-line", payload: { line: number }): void;
  (e: "missing", message: string): void;
}>();

const html = computed(() =>
  renderNoteMarkdown(props.content, {
    images: props.images,
    prompts: props.prompts,
    sourceLinked: props.sourceLinked,
  }),
);
const rootEl = ref<HTMLElement | null>(null);
const status = ref("");

interface DragState {
  pointerId: number;
  from: number;
  target: number;
  lastY: number;
  handle: HTMLElement;
  item: HTMLElement;
  startX: number;
  startY: number;
  scrollEl: HTMLElement | null;
  startScrollTop: number;
  raf: number | null;
}

interface KeyboardState {
  from: number;
  target: number;
  handle: HTMLElement;
  item: HTMLElement;
}

let drag: DragState | null = null;
let keyboard: KeyboardState | null = null;
let pendingFocusIndex: number | null = null;
let locatedTimer: ReturnType<typeof setTimeout> | undefined;

function cards(): HTMLElement[] {
  return Array.from(rootEl.value?.querySelectorAll<HTMLElement>("[data-note-ref-index]") ?? []);
}

function handleLabel(handle: HTMLElement): string {
  return (handle.getAttribute("aria-label") ?? "引用").replace(/^调整排序：/, "");
}

function insertionToFinal(insertion: number, from: number): number {
  return insertion > from ? insertion - 1 : insertion;
}

function finalToInsertion(target: number, from: number): number {
  return target > from ? target + 1 : target;
}

function resolveInsertion(x: number, y: number): number {
  const items = cards();
  if (items.length === 0) return 0;
  let best = { index: 0, after: false, distance: Number.POSITIVE_INFINITY };
  for (let i = 0; i < items.length; i += 1) {
    const rect = items[i].getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = x - cx;
    const dy = y - cy;
    const distance = dx * dx + dy * dy;
    if (distance < best.distance) {
      best = { index: i, after: Math.abs(dx) > Math.abs(dy) ? dx > 0 : dy > 0, distance };
    }
  }
  return best.index + (best.after ? 1 : 0);
}

function setDropMarker(x: number, y: number, width: number, height: number): void {
  const root = rootEl.value;
  if (!root) return;
  root.dataset.drop = "true";
  root.style.setProperty("--drop-x", `${x}px`);
  root.style.setProperty("--drop-y", `${y}px`);
  root.style.setProperty("--drop-w", `${width}px`);
  root.style.setProperty("--drop-h", `${height}px`);
}

function showDropMarker(insertion: number, target: number, from: number): void {
  const root = rootEl.value;
  if (!root) return;
  if (target === from || insertion < 0) {
    delete root.dataset.drop;
    return;
  }
  const items = cards();
  if (items.length === 0) return;
  const nextRect = items[insertion]?.getBoundingClientRect();
  const prevRect = items[insertion - 1]?.getBoundingClientRect();
  const sameRow =
    !!nextRect && !!prevRect && prevRect.bottom > nextRect.top && nextRect.bottom > prevRect.top;

  if (sameRow && nextRect && prevRect) {
    const top = Math.min(prevRect.top, nextRect.top);
    const bottom = Math.max(prevRect.bottom, nextRect.bottom);
    setDropMarker((prevRect.right + nextRect.left) / 2 - 1, top, 2, Math.max(2, bottom - top));
    return;
  }
  if (nextRect && insertion === 0) {
    setDropMarker(nextRect.left - 4, nextRect.top, 2, nextRect.height);
    return;
  }
  if (nextRect) {
    setDropMarker(nextRect.left, nextRect.top - 4, nextRect.width, 2);
    return;
  }
  if (prevRect) {
    setDropMarker(prevRect.right + 4, prevRect.top, 2, prevRect.height);
  }
}

function clearDropMarker(): void {
  if (!rootEl.value) return;
  delete rootEl.value.dataset.drop;
}

function updateDragVisual(x: number, y: number): void {
  if (!drag) return;
  drag.lastY = y;
  const scrollDelta = drag.scrollEl ? drag.scrollEl.scrollTop - drag.startScrollTop : 0;
  drag.item.style.setProperty("--drag-x", `${x - drag.startX}px`);
  drag.item.style.setProperty("--drag-y", `${y - drag.startY + scrollDelta}px`);
  const target = insertionToFinal(resolveInsertion(x, y), drag.from);
  drag.target = target;
  showDropMarker(finalToInsertion(target, drag.from), target, drag.from);
}

function autoScroll(): void {
  if (!drag?.scrollEl) return;
  const rect = drag.scrollEl.getBoundingClientRect();
  const zone = 48;
  if (drag.lastY < rect.top + zone) drag.scrollEl.scrollTop -= 10;
  else if (drag.lastY > rect.bottom - zone) drag.scrollEl.scrollTop += 10;
}

function onPointerMove(event: PointerEvent): void {
  if (!drag || event.pointerId !== drag.pointerId) return;
  updateDragVisual(event.clientX, event.clientY);
}

function removePointerListeners(): void {
  document.removeEventListener("pointermove", onPointerMove);
  document.removeEventListener("pointerup", onPointerUp);
  document.removeEventListener("pointercancel", onPointerCancel);
  document.removeEventListener("keydown", onDragKeydown);
}

function finishDrag(commit: boolean): void {
  if (!drag) return;
  const current = drag;
  removePointerListeners();
  if (current.raf !== null) cancelAnimationFrame(current.raf);
  if (current.handle.hasPointerCapture(current.pointerId)) {
    current.handle.releasePointerCapture(current.pointerId);
  }
  current.item.classList.remove("is-dragging");
  current.item.style.removeProperty("--drag-x");
  current.item.style.removeProperty("--drag-y");
  clearDropMarker();
  rootEl.value?.classList.remove("is-reordering");
  drag = null;
  if (commit && current.target !== current.from)
    commitReorder(current.from, current.target, current.handle);
}

function onPointerUp(event: PointerEvent): void {
  if (!drag || event.pointerId !== drag.pointerId) return;
  finishDrag(true);
}

function onPointerCancel(event: PointerEvent): void {
  if (!drag || event.pointerId !== drag.pointerId) return;
  status.value = "已取消排序";
  finishDrag(false);
}

function onDragKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape" && drag) {
    event.preventDefault();
    status.value = "已取消排序";
    finishDrag(false);
  }
}

function onPointerDown(event: PointerEvent): void {
  if (!props.reorderable || drag || keyboard || event.button !== 0) return;
  const target = event.target as HTMLElement | null;
  const handle = target?.closest<HTMLElement>("[data-note-ref-drag]");
  const item = handle?.closest<HTMLElement>("[data-note-ref-index]");
  if (!handle || !item || !rootEl.value?.contains(handle)) return;
  event.preventDefault();
  event.stopPropagation();
  handle.focus({ preventScroll: true });
  const from = Number(handle.dataset.noteRefDrag ?? item.dataset.noteRefIndex);
  if (!Number.isInteger(from)) return;
  drag = {
    pointerId: event.pointerId,
    from,
    target: from,
    lastY: event.clientY,
    handle,
    item,
    startX: event.clientX,
    startY: event.clientY,
    scrollEl: rootEl.value.closest<HTMLElement>("[data-note-preview]"),
    startScrollTop: rootEl.value.closest<HTMLElement>("[data-note-preview]")?.scrollTop ?? 0,
    raf: null,
  };
  rootEl.value.classList.add("is-reordering");
  item.classList.add("is-dragging");
  handle.setPointerCapture(event.pointerId);
  document.addEventListener("pointermove", onPointerMove);
  document.addEventListener("pointerup", onPointerUp);
  document.addEventListener("pointercancel", onPointerCancel);
  document.addEventListener("keydown", onDragKeydown);
  const tick = () => {
    if (!drag) return;
    autoScroll();
    drag.raf = requestAnimationFrame(tick);
  };
  drag.raf = requestAnimationFrame(tick);
}

function clearKeyboardState(): void {
  if (!keyboard) return;
  keyboard.handle.setAttribute("aria-pressed", "false");
  keyboard.item.classList.remove("is-dragging");
  clearDropMarker();
  rootEl.value?.classList.remove("is-reordering");
  keyboard = null;
}

function onKeyboardKeydown(event: KeyboardEvent): void {
  if (!props.reorderable || drag) return;
  const target = event.target as HTMLElement | null;
  const handle = target?.closest<HTMLElement>("[data-note-ref-drag]");
  if (!handle || !rootEl.value?.contains(handle)) return;
  const item = handle.closest<HTMLElement>("[data-note-ref-index]");
  if (!item) return;
  const from = Number(handle.dataset.noteRefDrag ?? item.dataset.noteRefIndex);
  if (!Number.isInteger(from)) return;

  if (!keyboard) {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    keyboard = { from, target: from, handle, item };
    handle.setAttribute("aria-pressed", "true");
    item.classList.add("is-dragging");
    rootEl.value.classList.add("is-reordering");
    return;
  }
  if (keyboard.handle !== handle) return;

  if (event.key === "Escape") {
    event.preventDefault();
    clearKeyboardState();
    status.value = "已取消排序";
    return;
  }
  if (event.key === " " || event.key === "Enter") {
    event.preventDefault();
    const { from: source, target: destination, handle: activeHandle } = keyboard;
    clearKeyboardState();
    if (destination !== source) commitReorder(source, destination, activeHandle);
    return;
  }
  const delta = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
  if (delta === 0) return;
  event.preventDefault();
  const count = cards().length;
  keyboard.target = Math.max(0, Math.min(count - 1, keyboard.target + delta));
  showDropMarker(finalToInsertion(keyboard.target, keyboard.from), keyboard.target, keyboard.from);
}

function commitReorder(from: number, to: number, handle: HTMLElement): void {
  pendingFocusIndex = to;
  status.value = `${handleLabel(handle)} 已移动到第 ${to + 1} 位`;
  emit("reorder-ref", { from, to });
}

function locateSource(index: number, label: string): void {
  if (!props.sourceLinked || !Number.isInteger(index)) return;
  const items = cards();
  for (const card of items) card.classList.remove("is-source-located");
  const card = items[index];
  card?.classList.add("is-source-located");
  if (locatedTimer) clearTimeout(locatedTimer);
  locatedTimer = setTimeout(() => card?.classList.remove("is-source-located"), 1200);
  status.value = `已在源码中定位：${label}`;
  emit("select-ref", { index });
}

function focusRef(index: number): void {
  const handle = rootEl.value?.querySelector<HTMLElement>(`[data-note-ref-drag="${index}"]`);
  handle?.focus({ preventScroll: true });
}

watch(
  () => props.content,
  async () => {
    if (pendingFocusIndex === null) return;
    const index = pendingFocusIndex;
    pendingFocusIndex = null;
    await nextTick();
    focusRef(index);
  },
);

onBeforeUnmount(() => {
  if (drag) finishDrag(false);
  clearKeyboardState();
  if (locatedTimer) clearTimeout(locatedTimer);
});

function onClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  if (target.closest("[data-note-ref-drag]")) return;
  // 双击图像本体：直接进全屏，快照由父级按正文图像顺序构造（含重复）。
  // 只认 img.note-image —— 右上角按钮 / 拖拽柄各有单击行为，不被双击接管。
  if (event.detail === 2 && target.closest("img.note-image")) {
    const card = target.closest<HTMLElement>("[data-note-ref-index]");
    const openButton = card?.querySelector<HTMLElement>("[data-note-open-image]");
    const resizeButton = card?.querySelector<HTMLElement>("[data-note-resize-image]");
    if (openButton) {
      emit("open-fullscreen", {
        id: openButton.dataset.noteOpenImage ?? "",
        index: Number(resizeButton?.dataset.noteImageIndex ?? "0"),
      });
      return;
    }
  }
  const locateButton = target.closest<HTMLElement>("[data-note-locate-ref]");
  if (locateButton) {
    locateSource(
      Number(locateButton.dataset.noteLocateRef),
      (locateButton.getAttribute("aria-label") ?? "引用").replace(/^在源码中定位：/, ""),
    );
    return;
  }
  const resizeButton = target.closest<HTMLElement>("[data-note-resize-image]");
  if (resizeButton) {
    const rect = resizeButton.getBoundingClientRect();
    const rawHeight = resizeButton.dataset.noteImageHeight ?? "";
    emit("resize-image", {
      id: resizeButton.dataset.noteResizeImage ?? "",
      occurrence: Number(resizeButton.dataset.noteImageIndex ?? "0"),
      run: resizeButton.dataset.noteImageRun ?? "",
      height: rawHeight === "" ? null : Number(rawHeight),
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, bottom: rect.bottom },
    });
    return;
  }
  const imageButton = target.closest<HTMLElement>("[data-note-open-image]");
  if (imageButton) {
    emit("open-image", imageButton.dataset.noteOpenImage ?? "");
    return;
  }
  const promptButton = target.closest<HTMLElement>("[data-note-open-prompt]");
  if (promptButton) {
    emit("open-prompt", promptButton.dataset.noteOpenPrompt ?? "");
    return;
  }
  const card = target.closest<HTMLElement>("[data-note-ref-index]");
  if (props.sourceLinked && card) {
    const locateButtonInCard = card.querySelector<HTMLElement>("[data-note-locate-ref]");
    locateSource(
      Number(card.dataset.noteRefIndex),
      (locateButtonInCard?.getAttribute("aria-label") ?? "引用").replace(/^在源码中定位：/, ""),
    );
    return;
  }
  if (target.closest("a")) {
    event.preventDefault();
    return;
  }
  // 分栏：点击普通块（标题 / 段落 / 列表 / 引用 / 代码块…）→ 按点击纵坐标换算源码行，通知父级定位。
  // 双击选词与拖选不触发；卡片 / 按钮分支已在前面处理。
  if (!props.sourceLinked || event.detail > 1 || window.getSelection()?.toString()) return;
  const block = target.closest<HTMLElement>("[data-source-line]");
  if (!block) return;
  const startLine = Number(block.dataset.sourceLine);
  const rawEndLine = Number(block.dataset.sourceEndLine ?? block.dataset.sourceLine);
  if (!Number.isInteger(startLine) || startLine < 1) return;
  const endLine = Number.isInteger(rawEndLine) && rawEndLine >= startLine ? rawEndLine : startLine;
  const rect = block.getBoundingClientRect();
  emit("select-line", {
    line: lineFromBlockClick(startLine, endLine, rect.top, rect.height, event.clientY),
  });
}
</script>

<template>
  <div
    ref="rootEl"
    class="note-md"
    :class="{ 'is-reorderable': reorderable, 'is-source-linked': sourceLinked }"
    @click="onClick"
    @pointerdown="onPointerDown"
    @keydown="onKeyboardKeydown"
    v-html="html"
  ></div>
  <p class="note-md-status" role="status">{{ status }}</p>
</template>

<style scoped>
.note-md {
  color: #e5e7eb;
  font-size: var(--fs-13);
  line-height: 1.75;
  overflow-wrap: anywhere;
  /* 固定为容器高度：否则长内容撑开的 block 会被 WebView2 算进 html.scrollHeight，
     在整页右侧多出一条滚动条；滚动交给父级 overflow-y-auto 容器。 */
  height: 100%;
}

.note-md > :first-child {
  margin-top: 0;
}

.note-md > :last-child {
  margin-bottom: 0;
}

.note-md :deep(h1),
.note-md :deep(h2),
.note-md :deep(h3) {
  margin: 1.3em 0 0.45em;
  font-weight: 600;
  color: #f3f4f6;
  line-height: 1.3;
}

.note-md :deep(h1) {
  font-size: 1.6em;
}

.note-md :deep(h2) {
  font-size: 1.35em;
}

.note-md :deep(h3) {
  font-size: 1.18em;
}

.note-md :deep(p) {
  margin: 0.75em 0;
}

.note-md :deep(span.note-image-row) {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.25em;
}

.note-md :deep(ul),
.note-md :deep(ol) {
  margin: 0.75em 0;
  padding-left: 1.6em;
}

.note-md :deep(ul) {
  list-style: disc;
}

.note-md :deep(ol) {
  list-style: decimal;
}

.note-md :deep(li) {
  margin: 0.25em 0;
}

.note-md :deep(li::marker) {
  color: #6b7280;
}

.note-md :deep(strong) {
  color: #f9fafb;
  font-weight: 600;
}

.note-md :deep(blockquote) {
  margin: 1em 0;
  border-left: 2px solid #3b82f6;
  border-radius: 0 6px 6px 0;
  background: rgb(17 24 39 / 0.45);
  padding: 0.6em 1em;
  color: #d1d5db;
}

.note-md :deep(code) {
  border: 1px solid #374151;
  border-radius: 4px;
  background: #0f172a;
  padding: 0.1em 0.35em;
  color: #bfdbfe;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.9em;
}

.note-md :deep(pre) {
  margin: 1em 0;
  overflow-x: auto;
  border: 1px solid #374151;
  border-radius: 8px;
  background: #0f172a;
  padding: 0.9em 1em;
}

.note-md :deep(pre code) {
  border: 0;
  background: transparent;
  padding: 0;
}

.note-md :deep(hr) {
  margin: 1.5em 0;
  border-color: #374151;
}

.note-md :deep(table) {
  width: 100%;
  margin: 1em 0;
  border-collapse: collapse;
}

.note-md :deep(th),
.note-md :deep(td) {
  border: 1px solid #374151;
  padding: 0.4em 0.6em;
  text-align: left;
}

.note-md :deep(th) {
  background: #111827;
  color: #f3f4f6;
  font-weight: 600;
}

.note-md :deep(a) {
  color: #93c5fd;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.note-md :deep(a:hover) {
  color: #bfdbfe;
}

.note-md :deep(span.note-image-card) {
  display: inline-block;
  position: relative;
  inline-size: fit-content;
  max-inline-size: 100%;
  margin: 0;
  vertical-align: top;
}

.note-md :deep(img.note-image) {
  display: block;
  max-width: 100%;
  max-height: 420px;
  height: auto;
  border: 1px solid #374151;
  border-radius: 8px;
  background: rgb(15 23 42 / 0.6);
  object-fit: contain;
  transition: transform 160ms ease;
}

.note-md :deep(img.note-image:hover) {
  transform: scale(1.01);
}

.note-md :deep(.note-ref-open) {
  position: absolute;
  top: 0.5rem;
  right: 0.5rem;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: 1.75rem;
  block-size: 1.75rem;
  padding: 0;
  border: 1px solid rgb(255 255 255 / 0.2);
  border-radius: 9999px;
  background: rgb(0 0 0 / 0.55);
  color: #fff;
  font-size: 0.875rem;
  line-height: 1;
  box-shadow: 0 4px 12px rgb(0 0 0 / 0.3);
  opacity: 0;
  pointer-events: none;
  transition:
    background-color 120ms ease,
    opacity 120ms ease;
}

.note-md :deep(span.note-image-card:hover .note-ref-open),
.note-md :deep(.note-prompt-card:hover .note-ref-open),
.note-md :deep(span.note-image-card:focus-within .note-ref-open),
.note-md :deep(.note-prompt-card:focus-within .note-ref-open),
.note-md :deep(.note-ref-open:focus-visible) {
  opacity: 1;
  pointer-events: auto;
}

.note-md :deep(.note-ref-open:hover),
.note-md :deep(.note-ref-open:focus-visible) {
  background: rgb(0 0 0 / 0.75);
}

.note-md :deep(.note-ref-open:focus-visible) {
  outline: 2px solid #60a5fa;
  outline-offset: 2px;
}

.note-md :deep(.note-image-height) {
  top: 2.5rem;
}

.note-md :deep(.note-ref-drag) {
  left: 0.5rem;
  right: auto;
  top: 0.5rem;
}

.note-md :deep(.note-ref-drag svg) {
  inline-size: 1em;
  block-size: 1em;
}

.note-md :deep(.note-ref-locate) {
  left: 0.5rem;
  right: auto;
  top: auto;
  bottom: 0.5rem;
}

.note-md :deep(.note-ref-locate svg) {
  inline-size: 1em;
  block-size: 1em;
}

.note-md.is-source-linked :deep(.note-ref-locate) {
  opacity: 0;
  pointer-events: auto;
}

.note-md.is-source-linked :deep(span.note-image-card:hover .note-ref-locate),
.note-md.is-source-linked :deep(.note-prompt-card:hover .note-ref-locate),
.note-md.is-source-linked :deep(span.note-image-card:focus-within .note-ref-locate),
.note-md.is-source-linked :deep(.note-prompt-card:focus-within .note-ref-locate),
.note-md.is-source-linked :deep(.note-ref-locate:focus-visible) {
  opacity: 1;
  pointer-events: auto;
}

.note-md :deep(.is-source-located),
.note-md :deep(.is-preview-located) {
  outline: 2px solid #60a5fa;
  outline-offset: 2px;
}

.note-md.is-reorderable :deep(.note-ref-drag) {
  opacity: 0;
  pointer-events: auto;
}

.note-md.is-reorderable :deep(span.note-image-card:hover .note-ref-drag),
.note-md.is-reorderable :deep(.note-prompt-card:hover .note-ref-drag),
.note-md.is-reorderable :deep(span.note-image-card:focus-within .note-ref-drag),
.note-md.is-reorderable :deep(.note-prompt-card:focus-within .note-ref-drag),
.note-md.is-reorderable :deep(.note-ref-drag:focus-visible),
.note-md.is-reordering :deep(.note-ref-drag) {
  opacity: 1;
  pointer-events: auto;
}

.note-md.is-reordering :deep(.is-dragging) {
  position: relative;
  z-index: 10;
  transform: translate(var(--drag-x, 0), var(--drag-y, 0)) scale(1.02);
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.45);
  opacity: 0.9;
  pointer-events: none;
}

.note-md[data-drop="true"]::after {
  content: "";
  position: fixed;
  left: var(--drop-x, 0);
  top: var(--drop-y, 0);
  z-index: 20;
  inline-size: var(--drop-w, 0);
  block-size: var(--drop-h, 2px);
  border-radius: 9999px;
  background: #60a5fa;
  box-shadow: 0 0 0 3px rgb(96 165 250 / 0.18);
  pointer-events: none;
}

.note-md-status {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.note-md :deep(.note-image-height svg) {
  inline-size: 1em;
  block-size: 1em;
}

.note-md :deep(.note-prompt-card) {
  position: relative;
  margin: 1em 0;
  border: 1px solid rgb(59 130 246 / 0.25);
  border-radius: 8px;
  background: rgb(59 130 246 / 0.08);
  padding: 0.75em 1em;
  transition:
    border-color 120ms ease,
    background-color 120ms ease;
}

.note-md :deep(.note-prompt-card:hover),
.note-md :deep(.note-prompt-card:focus-within) {
  border-color: rgb(59 130 246 / 0.5);
  background: rgb(59 130 246 / 0.14);
}

.note-md :deep(.note-prompt-card:focus-within) {
  outline: 2px solid #60a5fa;
  outline-offset: 2px;
}

.note-md :deep(.note-prompt-card .note-prompt-head) {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35em 0.5em;
  margin-bottom: 0.35em;
  padding-inline-end: 2rem;
}

.note-md :deep(.note-prompt-card h4) {
  margin: 0;
  font-size: 1em;
  font-weight: 600;
  color: #f3f4f6;
}

.note-md :deep(.note-ref-dup) {
  display: inline-flex;
  align-items: center;
  border: 1px solid rgb(245 158 11 / 0.5);
  border-radius: 9999px;
  padding: 0.05em 0.45em;
  background: rgb(245 158 11 / 0.12);
  color: #fbbf24;
  font-size: 0.75em;
  line-height: 1.4;
  white-space: nowrap;
}

.note-md :deep(span.note-image-card > .note-ref-dup) {
  position: absolute;
  top: 0.5rem;
  left: 0.5rem;
  z-index: 1;
}

.note-md :deep(.note-prompt-card p) {
  display: -webkit-box;
  margin: 0;
  padding-inline-end: 2rem;
  overflow: hidden;
  color: #cbd5e1;
  white-space: pre-wrap;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.note-md :deep(.note-missing) {
  display: inline-flex;
  align-items: center;
  border: 1px dashed #4b5563;
  border-radius: 6px;
  padding: 0.08em 0.45em;
  color: #9ca3af;
  text-decoration: none;
}

.note-md :deep(.note-invalid-ref) {
  max-inline-size: 100%;
  color: #fca5a5;
  background: rgb(239 68 68 / 0.16);
  text-decoration: underline wavy #f87171;
  text-decoration-skip-ink: none;
  text-underline-offset: 3px;
  overflow-wrap: anywhere;
}

.note-md :deep(.note-render-failed) {
  color: #fbbf24;
}

@media (prefers-reduced-motion: reduce) {
  .note-md :deep(img.note-image),
  .note-md :deep(.note-prompt-card),
  .note-md :deep(.note-ref-open) {
    transition: none;
  }

  .note-md :deep(img.note-image:hover) {
    transform: none;
  }

  .note-md.is-reordering :deep(.is-dragging) {
    transition: none;
  }
}
</style>
