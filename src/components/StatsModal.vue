<script setup lang="ts">
/**
 * StatsModal - 数据统计弹窗（侧栏「统计」入口）。
 * 每次打开实时查询；三域汇总卡 + 双域三列表格 + 独立的笔记统计区。
 */
import { computed, nextTick, ref, watch } from "vue";
import { commands, type Statistics } from "@/bindings";
import { ModalZ } from "@/utils/modalZ";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: "close"): void }>();

const stats = ref<Statistics | null>(null);
const loading = ref(false);
const error = ref("");
const closeButtonEl = ref<HTMLButtonElement | null>(null);
let previouslyFocused: HTMLElement | null = null;

// 每次打开都重新拉取，保证数字与当前数据一致（与 pm renderStatistics 行为一致）
watch(
  () => props.open,
  async (open) => {
    if (!open) {
      if (previouslyFocused) {
        previouslyFocused.focus({ preventScroll: true });
        previouslyFocused = null;
      }
      return;
    }
    previouslyFocused = document.activeElement as HTMLElement | null;
    loading.value = true;
    error.value = "";
    await nextTick();
    closeButtonEl.value?.focus({ preventScroll: true });
    try {
      stats.value = await commands.getStatistics();
    } catch (e) {
      error.value = String(e);
    } finally {
      loading.value = false;
    }
  },
  { immediate: true },
);

// 表格行分三段：① 非特殊标签（两域都有）② 两域同名的特殊标签（按提示词域顺序取交集）
// ③ 仅某一域有的特殊标签（缺的一侧渲染 `-`）。段 ① ② 的末行画边界，不额外加分组标题行。
/// Statistics 中的数值字段名（避免 keyof 含数组字段，取值时无需再断言）
type NumberStatKey = {
  [K in keyof Statistics]: Statistics[K] extends number ? K : never;
}[keyof Statistics];

const baseRows: Array<[string, NumberStatKey, NumberStatKey]> = [
  ["总数", "total_prompts", "total_images"],
  ["回收站", "deleted_prompts", "deleted_images"],
  ["标签组数", "prompt_tag_groups", "image_tag_groups"],
  ["标签总数", "total_prompt_tags", "total_image_tags"],
];

/// 一行：两域计数都可缺（缺 ⇒ 该格渲染 `-`）；segEnd 标记分组末行（画稍亮分界线）
type StatRow = { name: string; prompt?: number; image?: number; segEnd?: boolean };

const statRows = computed<StatRow[]>(() => {
  if (!stats.value) return [];
  const s = stats.value;
  const promptCounts = new Map(s.special_prompt_tags.map((c) => [c.name, c.count]));
  const imageCounts = new Map(s.special_image_tags.map((c) => [c.name, c.count]));
  const base: StatRow[] = baseRows.map(([name, p, i]) => ({ name, prompt: s[p], image: s[i] }));
  const shared: StatRow[] = s.special_prompt_tags
    .filter((p) => imageCounts.has(p.name))
    .map((p) => ({ name: p.name, prompt: p.count, image: imageCounts.get(p.name) }));
  const promptOnly: StatRow[] = s.special_prompt_tags
    .filter((p) => !imageCounts.has(p.name))
    .map((p) => ({ name: p.name, prompt: p.count }));
  const imageOnly: StatRow[] = s.special_image_tags
    .filter((i) => !promptCounts.has(i.name))
    .map((i) => ({ name: i.name, image: i.count }));

  const rows = [...base, ...shared, ...promptOnly, ...imageOnly];
  if (base.length) rows[base.length - 1].segEnd = true;
  if (shared.length) rows[base.length + shared.length - 1].segEnd = true;
  return rows;
});

const noteStatRows = computed(() => {
  const s = stats.value;
  if (!s) return [];
  return [
    { label: "总数", value: s.total_notes },
    { label: "回收站", value: s.deleted_notes },
    { label: "有图像引用", value: s.notes_with_image_refs },
    { label: "有提示词引用", value: s.notes_with_prompt_refs },
    { label: "无引用", value: s.notes_without_refs },
  ];
});

const activeSummary = computed(() => {
  const s = stats.value;
  return s
    ? {
        notes: s.total_notes - s.deleted_notes,
        prompts: s.total_prompts - s.deleted_prompts,
        images: s.total_images - s.deleted_images,
      }
    : null;
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 flex items-center justify-center bg-black/55 px-4 backdrop-blur-sm"
      :style="{ zIndex: ModalZ.statsModal }"
      @click.self="emit('close')"
    >
      <div
        data-navigation-dismiss
        class="stats-dialog flex max-h-[84vh] w-[min(52rem,94vw)] flex-col overflow-hidden rounded-xl border border-gray-700 bg-gray-800 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stats-title"
        @keydown.esc="emit('close')"
      >
        <header class="flex items-start justify-between gap-4 border-b border-gray-700 px-5 py-4">
          <div class="min-w-0">
            <h2 id="stats-title" class="stats-title text-base font-semibold text-gray-100">
              数据统计
            </h2>
            <p class="mt-1 text-xs text-gray-400">每次打开实时读取，不缓存统计结果</p>
          </div>
          <button
            ref="closeButtonEl"
            type="button"
            title="关闭"
            aria-label="关闭"
            class="stats-close flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-700 hover:text-gray-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
            @click="emit('close')"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
              aria-hidden="true"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </header>

        <p v-if="error" role="alert" class="px-5 py-6 text-sm text-red-400">
          统计加载失败：{{ error }}
        </p>
        <p
          v-else-if="loading"
          role="status"
          class="flex flex-1 items-center justify-center gap-2 px-5 py-8 text-sm text-gray-400"
        >
          <span class="h-2 w-2 animate-pulse rounded-full bg-blue-400" aria-hidden="true"></span>
          正在统计...
        </p>

        <div v-else-if="stats" class="flex min-h-0 flex-1 flex-col gap-4 px-5 py-4">
          <div v-if="activeSummary" class="stats-summary-grid">
            <div class="stats-card stats-card-note-domain">
              <span class="stats-card-label">笔记</span>
              <strong class="stats-card-value">{{ activeSummary.notes }}</strong>
              <span class="stats-card-note">条未删除记录</span>
            </div>
            <div class="stats-card stats-card-prompt">
              <span class="stats-card-label">提示词</span>
              <strong class="stats-card-value">{{ activeSummary.prompts }}</strong>
              <span class="stats-card-note">条未删除记录</span>
            </div>
            <div class="stats-card stats-card-image">
              <span class="stats-card-label">图像</span>
              <strong class="stats-card-value">{{ activeSummary.images }}</strong>
              <span class="stats-card-note">条未删除记录</span>
            </div>
          </div>

          <div class="stats-content-grid">
            <section role="group" aria-label="笔记统计" class="stats-note-section">
              <table class="stats-note-table">
                <caption>
                  笔记统计
                </caption>
                <thead>
                  <tr>
                    <th scope="col">统计项</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in noteStatRows" :key="row.label">
                    <td>
                      <span>{{ row.label }}</span>
                      <strong>{{ row.value }}</strong>
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>

            <div class="stats-table-wrap min-h-0" role="region" aria-label="统计表格" tabindex="0">
              <table class="stats-table">
                <caption>
                  基础与特殊标签统计
                </caption>
                <thead>
                  <tr>
                    <th scope="col">统计项</th>
                    <th scope="col">
                      <span class="domain-dot domain-prompt" aria-hidden="true"></span>提示词
                    </th>
                    <th scope="col">
                      <span class="domain-dot domain-image" aria-hidden="true"></span>图像
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(row, i) in statRows"
                    :key="row.name"
                    :class="{ 'stats-row-end': row.segEnd || i === statRows.length - 1 }"
                  >
                    <th scope="row">{{ row.name }}</th>
                    <td :class="row.prompt === undefined ? 'is-empty' : 'is-prompt'">
                      {{ row.prompt ?? "-" }}
                    </td>
                    <td :class="row.image === undefined ? 'is-empty' : 'is-image'">
                      {{ row.image ?? "-" }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <p class="stats-footnote">`-` 表示该域没有对应统计项</p>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.stats-dialog {
  container: stats-dialog / inline-size;
}

.stats-title {
  text-wrap: balance;
}

.stats-close {
  min-inline-size: 2rem;
  min-block-size: 2rem;
}

.stats-summary-grid,
.stats-content-grid {
  display: grid;
  gap: 0.75rem;
}

.stats-summary-grid {
  grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
}

.stats-card {
  display: grid;
  gap: 0.125rem;
  border: 1px solid rgb(255 255 255 / 0.08);
  border-radius: 0.75rem;
  padding: 0.75rem 0.875rem;
  background: rgb(255 255 255 / 0.03);
}

.stats-card-note-domain {
  border-inline-start: 3px solid #94a3b8;
}

.stats-card-prompt {
  border-inline-start: 3px solid #a78bfa;
}

.stats-card-image {
  border-inline-start: 3px solid #60a5fa;
}

.stats-card-label {
  font-size: 0.75rem;
  color: #9ca3af;
}

.stats-card-value {
  font-size: 1.5rem;
  font-weight: 650;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  color: #f3f4f6;
}

.stats-card-note {
  font-size: 0.6875rem;
  color: #6b7280;
}

.stats-content-grid {
  grid-template-columns: minmax(0, 1fr);
  min-block-size: 0;
}

@container stats-dialog (min-width: 40rem) {
  .stats-summary-grid,
  .stats-content-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .stats-content-grid {
    align-items: start;
  }

  .stats-note-section {
    grid-column: 1;
  }

  .stats-table-wrap {
    grid-column: 2 / span 2;
  }
}

.stats-note-section {
  border: 1px solid rgb(255 255 255 / 0.08);
  border-radius: 0.75rem;
  padding: 0 0.875rem 0.5rem;
  background: rgb(255 255 255 / 0.02);
}

.stats-note-table {
  inline-size: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.8125rem;
}

.stats-note-table caption {
  padding-block: 0.5rem;
  text-align: start;
  font-size: 0.75rem;
  font-weight: 500;
  color: #d1d5db;
}

.stats-note-table th {
  padding-block: 0.35rem;
  text-align: start;
  font-size: 0.6875rem;
  font-weight: 400;
  color: #6b7280;
  border-block-end: 1px solid rgb(255 255 255 / 0.08);
}

.stats-note-table td {
  padding-block: 0.4rem;
  border-block-end: 1px solid rgb(255 255 255 / 0.06);
}

.stats-note-table tr:last-child td {
  border-block-end: 0;
}

.stats-note-table td span {
  font-size: 0.75rem;
  color: #9ca3af;
}

.stats-note-table td strong {
  float: inline-end;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: #e5e7eb;
}

.stats-table-wrap {
  overflow: auto;
  max-inline-size: 100%;
  border: 1px solid rgb(255 255 255 / 0.08);
  border-radius: 0.75rem;
  container-type: inline-size;
  scrollbar-width: thin;
  scrollbar-color: #4b5563 transparent;
}

.stats-table-wrap:focus-visible {
  outline: 2px solid #60a5fa;
  outline-offset: 2px;
}

.stats-table {
  --label-prompt: "提示词";
  --label-image: "图像";
  inline-size: fit-content;
  min-inline-size: 16rem;
  max-inline-size: 100%;
  margin-inline: auto;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.8125rem;
}

.stats-table caption {
  padding: 0.625rem 0.875rem;
  text-align: start;
  font-size: 0.6875rem;
  color: #9ca3af;
  border-block-end: 1px solid rgb(255 255 255 / 0.06);
}

.stats-table thead th {
  position: sticky;
  inset-block-start: 0;
  z-index: 2;
  padding: 0.4rem 0.6rem;
  text-align: end;
  font-weight: 500;
  color: #d1d5db;
  background: #1f2937;
  border-block-end: 1px solid #4b5563;
  white-space: nowrap;
}

.stats-table thead th:first-child {
  text-align: start;
  inset-inline-start: 0;
  z-index: 3;
}

.domain-dot {
  display: inline-block;
  inline-size: 0.45rem;
  block-size: 0.45rem;
  margin-inline-end: 0.375rem;
  border-radius: 9999px;
  vertical-align: middle;
}

.domain-prompt {
  background: #a78bfa;
}

.domain-image {
  background: #60a5fa;
}

.stats-table tbody th {
  position: sticky;
  inset-inline-start: 0;
  z-index: 1;
  padding: 0.4rem 0.6rem;
  text-align: start;
  font-weight: 400;
  color: #9ca3af;
  background: #1f2937;
  white-space: nowrap;
}

.stats-table tbody td {
  padding: 0.4rem 0.6rem;
  text-align: end;
  font-variant-numeric: tabular-nums;
  color: #e5e7eb;
  border-block-end: 1px solid rgb(255 255 255 / 0.06);
  white-space: nowrap;
}

.stats-table tbody tr:last-child th,
.stats-table tbody tr:last-child td {
  border-block-end: 0;
}

.stats-table tbody tr.stats-row-end th,
.stats-table tbody tr.stats-row-end td {
  border-block-end-color: #4b5563;
}

.stats-table tbody th,
.stats-table tbody td {
  transition: background-color 120ms ease;
}

@media (hover: hover) {
  .stats-table tbody tr:hover th,
  .stats-table tbody tr:hover td {
    background: rgb(255 255 255 / 0.04);
  }
}

.stats-table td.is-prompt {
  color: #ddd6fe;
}

.stats-table td.is-image {
  color: #dbeafe;
}

.stats-table td.is-empty {
  color: #6b7280;
}

.stats-footnote {
  font-size: 0.6875rem;
  color: #6b7280;
  text-align: end;
}

@container (max-width: 28rem) {
  .stats-table,
  .stats-table tbody,
  .stats-table tr,
  .stats-table th,
  .stats-table td {
    display: block;
  }

  .stats-table thead {
    display: none;
  }

  .stats-table tbody tr {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.375rem 0.75rem;
    padding: 0.75rem;
    border-block-end: 1px solid rgb(255 255 255 / 0.06);
  }

  .stats-table tbody th {
    position: static;
    grid-column: 1 / -1;
    padding: 0;
    background: transparent;
    color: #d1d5db;
    font-weight: 500;
  }

  .stats-table tbody td {
    padding: 0;
    text-align: start;
    border: 0;
  }

  .stats-table tbody td::before {
    display: block;
    margin-block-end: 0.125rem;
    font-size: 0.6875rem;
    color: #6b7280;
  }

  .stats-table tbody td.is-prompt::before {
    content: var(--label-prompt) ": ";
  }

  .stats-table tbody td.is-image::before {
    content: var(--label-image) ": ";
  }

  .stats-table tbody td.is-empty::before {
    content: "";
  }
}

@media (pointer: coarse) {
  .stats-close {
    min-inline-size: 2.75rem;
    min-block-size: 2.75rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .stats-table tbody th,
  .stats-table tbody td {
    transition: none;
  }
}
</style>
