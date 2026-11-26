<script setup lang="ts">
/**
 * 备忘录 Markdown 阅读视图：渲染 + 引用点击。
 * 图像用原图 URL（由页面按 resolved 引用映射给出）；已删目标由渲染层输出置灰文本。
 */
import { computed } from "vue";
import {
  renderMemoMarkdown,
  type MemoImageRenderRef,
  type MemoPromptRenderRef,
} from "../memoRender";

const props = defineProps<{
  content: string;
  images: Record<string, MemoImageRenderRef>;
  prompts: Record<string, MemoPromptRenderRef>;
}>();

const emit = defineEmits<{
  (e: "open-image", id: string): void;
  (e: "open-prompt", id: string): void;
  (e: "missing", message: string): void;
}>();

const html = computed(() =>
  renderMemoMarkdown(props.content, { images: props.images, prompts: props.prompts }),
);

function onClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  const imageEl = target.closest<HTMLElement>("[data-memo-image]");
  if (imageEl) {
    const ref = props.images[imageEl.dataset.memoImage ?? ""];
    if (!ref || ref.is_deleted) emit("missing", "图像已删除");
    else emit("open-image", ref.id);
    return;
  }
  const promptEl = target.closest<HTMLElement>("[data-memo-prompt]");
  if (promptEl) {
    event.preventDefault();
    const ref = props.prompts[promptEl.dataset.memoPrompt ?? ""];
    if (!ref || ref.is_deleted) emit("missing", "提示词已在回收站");
    else emit("open-prompt", ref.id);
    return;
  }
  // 外部链接不在应用内导航
  if (target.closest("a")) event.preventDefault();
}
</script>

<template>
  <div class="memo-md" @click="onClick" v-html="html"></div>
</template>

<style scoped>
.memo-md {
  color: #e5e7eb;
  font-size: var(--fs-13);
  line-height: 1.75;
  overflow-wrap: anywhere;
}

.memo-md > :first-child {
  margin-top: 0;
}

.memo-md > :last-child {
  margin-bottom: 0;
}

.memo-md :deep(h1),
.memo-md :deep(h2),
.memo-md :deep(h3) {
  margin: 1.3em 0 0.45em;
  font-weight: 600;
  color: #f3f4f6;
  line-height: 1.3;
}

.memo-md :deep(h1) {
  font-size: 1.6em;
}

.memo-md :deep(h2) {
  font-size: 1.35em;
}

.memo-md :deep(h3) {
  font-size: 1.18em;
}

.memo-md :deep(p) {
  margin: 0.75em 0;
}

.memo-md :deep(ul),
.memo-md :deep(ol) {
  margin: 0.75em 0;
  padding-left: 1.6em;
}

.memo-md :deep(ul) {
  list-style: disc;
}

.memo-md :deep(ol) {
  list-style: decimal;
}

.memo-md :deep(li) {
  margin: 0.25em 0;
}

.memo-md :deep(li::marker) {
  color: #6b7280;
}

.memo-md :deep(strong) {
  color: #f9fafb;
  font-weight: 600;
}

.memo-md :deep(blockquote) {
  margin: 1em 0;
  border-left: 2px solid #3b82f6;
  border-radius: 0 6px 6px 0;
  background: rgb(17 24 39 / 0.45);
  padding: 0.6em 1em;
  color: #d1d5db;
}

.memo-md :deep(code) {
  border: 1px solid #374151;
  border-radius: 4px;
  background: #0f172a;
  padding: 0.1em 0.35em;
  color: #bfdbfe;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.9em;
}

.memo-md :deep(pre) {
  margin: 1em 0;
  overflow-x: auto;
  border: 1px solid #374151;
  border-radius: 8px;
  background: #0f172a;
  padding: 0.9em 1em;
}

.memo-md :deep(pre code) {
  border: 0;
  background: transparent;
  padding: 0;
}

.memo-md :deep(hr) {
  margin: 1.5em 0;
  border-color: #374151;
}

.memo-md :deep(table) {
  width: 100%;
  margin: 1em 0;
  border-collapse: collapse;
}

.memo-md :deep(th),
.memo-md :deep(td) {
  border: 1px solid #374151;
  padding: 0.4em 0.6em;
  text-align: left;
}

.memo-md :deep(th) {
  background: #111827;
  color: #f3f4f6;
  font-weight: 600;
}

.memo-md :deep(a) {
  color: #93c5fd;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.memo-md :deep(a:hover) {
  color: #bfdbfe;
}

.memo-md :deep(img.memo-image) {
  display: block;
  max-width: 100%;
  max-height: 420px;
  height: auto;
  margin: 1em 0;
  border: 1px solid #374151;
  border-radius: 8px;
  background: rgb(15 23 42 / 0.6);
  object-fit: contain;
  cursor: zoom-in;
  transition: transform 160ms ease;
}

.memo-md :deep(img.memo-image:hover) {
  transform: scale(1.01);
}

.memo-md :deep(.memo-prompt-card) {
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

.memo-md :deep(.memo-prompt-card:hover),
.memo-md :deep(.memo-prompt-card:focus-within) {
  border-color: rgb(59 130 246 / 0.5);
  background: rgb(59 130 246 / 0.14);
}

.memo-md :deep(.memo-prompt-card:focus-within) {
  outline: 2px solid #60a5fa;
  outline-offset: 2px;
}

.memo-md :deep(.memo-prompt-card h4) {
  margin: 0 0 0.35em;
  font-size: 1em;
  font-weight: 600;
  color: #f3f4f6;
}

.memo-md :deep(.memo-prompt-card__link) {
  position: relative;
  color: #93c5fd;
  text-decoration: none;
}

.memo-md :deep(.memo-prompt-card__link::after) {
  content: "";
  position: absolute;
  inset: 0;
}

.memo-md :deep(.memo-prompt-card p) {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  color: #cbd5e1;
  white-space: pre-wrap;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.memo-md :deep(.memo-missing) {
  display: inline-flex;
  align-items: center;
  border: 1px dashed #4b5563;
  border-radius: 6px;
  padding: 0.08em 0.45em;
  color: #9ca3af;
  text-decoration: none;
}

@media (prefers-reduced-motion: reduce) {
  .memo-md :deep(img.memo-image),
  .memo-md :deep(.memo-prompt-card) {
    transition: none;
  }

  .memo-md :deep(img.memo-image:hover) {
    transform: none;
  }
}
</style>
