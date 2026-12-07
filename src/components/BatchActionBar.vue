<script setup lang="ts">
/**
 * BatchActionBar - 通用底部批量操作工具栏（供图像/提示词等页面复用）。
 * 形态参考 pm 的批量工具栏：固定底部居中、深色半透明 + 模糊、上滑动画。
 * 仅负责 UI 展示与事件派发，业务逻辑由父组件处理；添加标签弹窗内置于此。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import type { TagDomain } from "@/bindings";
import TagAutocompleteInput from "@/features/tag/components/TagAutocompleteInput.vue";
import QuickTagChips from "@/features/tag/components/QuickTagChips.vue";
import { ModalZ } from "@/utils/modalZ";

export type BatchAction = "selectAll" | "invert" | "addTag" | "favorite" | "delete" | "cancel";

const props = withDefaults(
  defineProps<{
    open: boolean;
    count: number;
    /** 快捷标签所属域；无添加标签按钮的页面可不传 */
    domain?: TagDomain;
    /** 需要显示的按钮，按此处顺序排列 */
    buttons?: BatchAction[];
    /** 标签自动完成候选（两域合并去重，由父页注入；不传则退化为普通输入框） */
    suggestions?: string[];
  }>(),
  {
    buttons: () => ["selectAll", "invert", "addTag", "favorite", "delete", "cancel"],
    suggestions: () => [],
  },
);

const emit = defineEmits<{
  (e: "select-all"): void;
  (e: "invert"): void;
  (e: "add-tag", tag: string): void;
  (e: "favorite"): void;
  (e: "delete"): void;
  (e: "cancel"): void;
}>();

function has(action: BatchAction): boolean {
  return props.buttons.includes(action);
}

function hasAny(...actions: BatchAction[]): boolean {
  return actions.some(has);
}

const hasSelection = computed(() => hasAny("selectAll", "invert"));
const hasRegular = computed(() => hasAny("addTag", "favorite"));
const hasDanger = computed(() => has("delete"));
const hasCancel = computed(() => has("cancel"));

const ACTION_CLASS: Record<BatchAction, string> = {
  selectAll: "action-secondary",
  invert: "action-secondary",
  addTag: "action-primary",
  favorite: "action-favorite",
  delete: "action-danger",
  cancel: "action-ghost",
};

function actionClass(action: BatchAction): string {
  return `batch-action ${ACTION_CLASS[action]}`;
}

// ---- 工具栏键盘导航：原生 focusgroup 不可用时退回 roving tabindex ----
const toolbarEl = ref<HTMLElement | null>(null);
let detachToolbarFocus: (() => void) | null = null;

function setupToolbarFocus(): void {
  detachToolbarFocus?.();
  detachToolbarFocus = null;
  const bar = toolbarEl.value;
  if (!bar || "focusGroup" in HTMLElement.prototype) return;

  const items = Array.from(bar.querySelectorAll<HTMLButtonElement>("button"));
  if (items.length === 0) return;
  items.forEach((button, index) => (button.tabIndex = index === 0 ? 0 : -1));

  const onFocusIn = (event: FocusEvent) => {
    const target = event.target as HTMLButtonElement | null;
    if (!target || !items.includes(target)) return;
    items.forEach((button) => (button.tabIndex = button === target ? 0 : -1));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLButtonElement | null;
    if (!target || !items.includes(target)) return;
    const index = items.indexOf(target);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % items.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else return;
    event.preventDefault();
    items[next].focus();
  };

  bar.addEventListener("focusin", onFocusIn);
  bar.addEventListener("keydown", onKeyDown);
  detachToolbarFocus = () => {
    bar.removeEventListener("focusin", onFocusIn);
    bar.removeEventListener("keydown", onKeyDown);
  };
}

watch(
  [() => props.open, () => props.buttons.join(",")],
  async () => {
    if (!props.open) {
      detachToolbarFocus?.();
      detachToolbarFocus = null;
      return;
    }
    await nextTick();
    setupToolbarFocus();
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  detachToolbarFocus?.();
  detachToolbarFocus = null;
});

// ---- 添加标签弹窗 ----
const tagDlgOpen = ref(false);
const tagInput = ref("");
const tagInputEl = ref<InstanceType<typeof TagAutocompleteInput> | null>(null);

// 弹窗打开时自动聚焦输入框
watch(tagDlgOpen, async (v) => {
  if (v) {
    await nextTick();
    tagInputEl.value?.focus();
  }
});

function openTagDialog() {
  tagInput.value = "";
  tagDlgOpen.value = true;
}

// 提交后不立刻关闭：由父组件根据添加结果调用 closeTagDialog()，失败时保持打开便于修改
function submitAddTag() {
  const tag = tagInput.value.trim();
  if (!tag) {
    tagDlgOpen.value = false;
    return;
  }
  emit("add-tag", tag);
}

// 自动完成选中候选：填入输入框并立即提交（复用父级流程，失败时弹窗保持打开）
function pickTag(name: string) {
  tagInput.value = name;
  submitAddTag();
}

// 供父组件成功后关闭弹窗并清空输入
function closeTagDialog() {
  tagInput.value = "";
  tagDlgOpen.value = false;
}

defineExpose({ closeTagDialog });
</script>

<template>
  <Teleport to="body">
    <!-- 底部工具栏：状态 / 选择 / 常规 / 危险 / 退出 按语义分组 -->
    <div
      v-if="open"
      ref="toolbarEl"
      role="toolbar"
      aria-label="批量操作"
      aria-orientation="horizontal"
      focusgroup="toolbar wrap"
      class="fixed bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-[rgba(30,30,40,0.95)] px-4 py-2.5 shadow-2xl backdrop-blur-md"
      :style="{ zIndex: ModalZ.batchActionBar }"
    >
      <span class="whitespace-nowrap text-[13px] text-white/80">
        已选择 <span class="font-semibold tabular-nums text-white">{{ count }}</span> 项
      </span>

      <div v-if="hasSelection" role="group" aria-label="选择操作" class="flex items-center gap-1.5">
        <button
          v-if="has('selectAll')"
          type="button"
          :class="actionClass('selectAll')"
          @click="emit('select-all')"
        >
          全选
        </button>
        <button
          v-if="has('invert')"
          type="button"
          :class="actionClass('invert')"
          @click="emit('invert')"
        >
          反选
        </button>
      </div>

      <span
        v-if="hasSelection && (hasRegular || hasDanger || hasCancel)"
        role="separator"
        aria-orientation="vertical"
        class="h-5 w-px bg-white/15"
      ></span>

      <div v-if="hasRegular" role="group" aria-label="常规操作" class="flex items-center gap-1.5">
        <button
          v-if="has('addTag')"
          type="button"
          :class="actionClass('addTag')"
          @click="openTagDialog"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            aria-hidden="true"
            focusable="false"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              d="M20.6 13.4 12 22l-9-9V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"
            />
            <circle cx="7.5" cy="7.5" r="1.2" />
          </svg>
          添加标签
        </button>
        <button
          v-if="has('favorite')"
          type="button"
          :class="actionClass('favorite')"
          @click="emit('favorite')"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            aria-hidden="true"
            focusable="false"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              d="m12 3.5 2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8L6.6 20l1-6L3.3 9.9l6-.9L12 3.5Z"
            />
          </svg>
          切换收藏
        </button>
      </div>

      <span
        v-if="hasRegular && (hasDanger || hasCancel)"
        role="separator"
        aria-orientation="vertical"
        class="h-5 w-px bg-white/15"
      ></span>

      <div v-if="hasDanger" role="group" aria-label="危险操作" class="flex items-center">
        <button type="button" :class="actionClass('delete')" @click="emit('delete')">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            aria-hidden="true"
            focusable="false"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13"
            />
          </svg>
          删除到回收站
        </button>
      </div>

      <span
        v-if="hasDanger && hasCancel"
        role="separator"
        aria-orientation="vertical"
        class="h-5 w-px bg-white/15"
      ></span>

      <div v-if="hasCancel" role="group" aria-label="退出" class="flex items-center">
        <button type="button" :class="actionClass('cancel')" @click="emit('cancel')">取消</button>
      </div>
    </div>

    <!-- 添加标签弹窗 -->
    <div
      v-if="tagDlgOpen"
      data-shortcut-blocker
      class="fixed inset-0 flex items-center justify-center bg-black/40"
      :style="{ zIndex: ModalZ.batchBarDialog }"
    >
      <div class="w-80 max-w-[90vw] rounded-lg border p-4 shadow-sm border-gray-700 bg-gray-800">
        <h3 class="text-center text-base font-semibold text-gray-100">批量添加标签</h3>
        <TagAutocompleteInput
          ref="tagInputEl"
          v-model="tagInput"
          :candidates="suggestions"
          input-class="mt-3 w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 border-gray-600 bg-gray-800 text-gray-200 placeholder-gray-500"
          placeholder="标签名"
          @select="pickTag"
          @submit="submitAddTag"
        />
        <QuickTagChips v-if="domain" :domain="domain" @add="pickTag" />
        <div class="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            class="rounded-lg border py-2 text-sm transition-colors border-gray-600 text-gray-200 hover:bg-gray-700"
            @click="tagDlgOpen = false"
          >
            取消
          </button>
          <button
            type="button"
            class="rounded-lg bg-blue-600 py-2 text-sm text-white transition-colors hover:bg-blue-500"
            @click="submitAddTag"
          >
            确定
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.batch-action {
  display: inline-flex;
  min-block-size: 1.5rem;
  min-inline-size: 1.5rem;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  border-radius: 0.5rem;
  padding: 0.375rem 0.75rem;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.25rem;
  white-space: nowrap;
}

.batch-action svg {
  inline-size: 1rem;
  block-size: 1rem;
  flex: none;
}

.batch-action:focus-visible {
  outline: 2px solid #60a5fa;
  outline-offset: 2px;
}

.action-secondary {
  border: 1px solid rgb(255 255 255 / 0.15);
  background: rgb(255 255 255 / 0.05);
  color: #e5e7eb;
}

.action-primary {
  background: #2563eb;
  color: #fff;
}

.action-favorite {
  border: 1px solid rgb(245 158 11 / 0.45);
  background: rgb(245 158 11 / 0.12);
  color: #fcd34d;
}

.action-danger {
  background: #dc2626;
  color: #fff;
}

.action-ghost {
  color: #9ca3af;
}

@media (hover: hover) {
  .action-secondary:hover {
    background: rgb(255 255 255 / 0.1);
    color: #fff;
  }

  .action-primary:hover {
    background: #3b82f6;
  }

  .action-favorite:hover {
    background: rgb(245 158 11 / 0.2);
  }

  .action-danger:hover {
    background: #ef4444;
  }

  .action-ghost:hover {
    background: rgb(255 255 255 / 0.1);
    color: #e5e7eb;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .batch-action {
    transition:
      background-color 120ms ease,
      border-color 120ms ease,
      color 120ms ease;
  }
}

@media (pointer: coarse) {
  .batch-action {
    min-block-size: 2.5rem;
    min-inline-size: 2.5rem;
  }
}
</style>
