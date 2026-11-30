<script setup lang="ts">
/**
 * 笔记 Markdown 阅读视图：渲染 + 引用右上「打开详情」按钮。
 * 图像 / 提示词正文不跳转；已删目标由渲染层输出置灰文本。
 */
import { computed } from "vue";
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
}>();

const emit = defineEmits<{
  (e: "open-image", id: string): void;
  (e: "open-prompt", id: string): void;
  (e: "resize-image", request: NoteImageResizeRequest): void;
  (e: "missing", message: string): void;
}>();

const html = computed(() =>
  renderNoteMarkdown(props.content, { images: props.images, prompts: props.prompts }),
);

function onClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null;
  if (!target) return;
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
  // 外部链接不在应用内导航
  if (target.closest("a")) event.preventDefault();
}
</script>

<template>
  <div class="note-md" @click="onClick" v-html="html"></div>
</template>

<style scoped>
.note-md {
  color: #e5e7eb;
  font-size: var(--fs-13);
  line-height: 1.75;
  overflow-wrap: anywhere;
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

.note-md :deep(.note-prompt-card h4) {
  margin: 0 0 0.35em;
  padding-inline-end: 2rem;
  font-size: 1em;
  font-weight: 600;
  color: #f3f4f6;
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

@media (prefers-reduced-motion: reduce) {
  .note-md :deep(img.note-image),
  .note-md :deep(.note-prompt-card),
  .note-md :deep(.note-ref-open) {
    transition: none;
  }

  .note-md :deep(img.note-image:hover) {
    transform: none;
  }
}
</style>
