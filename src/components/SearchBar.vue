<script setup lang="ts">
/**
 * 搜索框（提示词 / 图像 / 笔记共用）：整组外框 + 输入框 + 清除 + 正则 + 最近搜索 + 搜索说明。
 * 最近搜索词最多 10 条、三入口共用，存 localStorage；点击输入框或时钟按钮展开。
 */
import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import SearchHelpPopover from "@/components/SearchHelpPopover.vue";
import { ModalZ } from "@/utils/modalZ";
import {
  addRecentSearch,
  clearRecentSearches,
  recentSearches,
  removeRecentSearch,
  type RecentSearch,
} from "@/features/search/recentSearches";

const props = withDefaults(
  defineProps<{
    modelValue: string;
    regexMode: boolean;
    scope: "prompt" | "image" | "note";
    placeholder: string;
    regexPlaceholder?: string;
    id?: string;
    label?: string;
    description?: string;
    helpTeleport?: boolean;
  }>(),
  { helpTeleport: true },
);

const emit = defineEmits<{
  (e: "update:modelValue", v: string): void;
  (e: "update:regexMode", v: boolean): void;
}>();

const barRef = ref<HTMLElement | null>(null);
const searchInput = ref<HTMLInputElement | null>(null);
const composing = ref(false);
let lastCompositionEndAt: number | null = null;
const helpRef = ref<InstanceType<typeof SearchHelpPopover> | null>(null);
const recentPanelRef = ref<HTMLElement | null>(null);
const recentOpen = ref(false);
const recentActive = ref(0);
const recentPos = ref({ top: "0px", left: "0px", width: "0px", maxHeight: "18rem" });
const inputId = computed(() => props.id ?? `search-${props.scope}`);
const descriptionId = computed(() => `${inputId.value}-description`);
const recentListId = computed(() => `${inputId.value}-recent`);

defineExpose({
  focus: () => searchInput.value?.focus(),
  closeHelp: () => helpRef.value?.close(),
  openRecent,
  closeRecent,
  get inputEl() {
    return searchInput.value;
  },
});

function clear() {
  emit("update:modelValue", "");
  searchInput.value?.focus();
}

function onCompositionStart(): void {
  composing.value = true;
}

function onCompositionEnd(e: Event): void {
  composing.value = false;
  lastCompositionEndAt = e.timeStamp;
  closeRecent();
  emit("update:modelValue", (e.target as HTMLInputElement).value);
}

function onInput(e: Event): void {
  const event = e as InputEvent;
  if (composing.value || event.isComposing) return;
  closeRecent();
  emit("update:modelValue", (e.target as HTMLInputElement).value);
}

function openRecent() {
  if (recentOpen.value) return;
  const rect = barRef.value?.getBoundingClientRect();
  if (!rect) return;
  const width = Math.min(Math.max(rect.width, 256), window.innerWidth - 16);
  const top = rect.bottom + 6;
  recentPos.value = {
    top: `${top}px`,
    left: `${Math.min(Math.max(8, rect.left), window.innerWidth - width - 8)}px`,
    width: `${width}px`,
    maxHeight: `${Math.max(128, window.innerHeight - top - 8)}px`,
  };
  recentActive.value = Math.min(recentActive.value, Math.max(0, recentSearches.value.length - 1));
  recentOpen.value = true;
  helpRef.value?.close();
  document.addEventListener("mousedown", onDocMouseDown, true);
  window.addEventListener("resize", closeRecent);
  window.addEventListener("scroll", onScroll, true);
}

function onScroll(e: Event): void {
  const target = e.target as Node | null;
  if (!target) return;
  if (barRef.value?.contains(target) || recentPanelRef.value?.contains(target)) return;
  closeRecent();
}

function closeRecent() {
  if (!recentOpen.value) return;
  recentOpen.value = false;
  document.removeEventListener("mousedown", onDocMouseDown, true);
  window.removeEventListener("resize", closeRecent);
  window.removeEventListener("scroll", onScroll, true);
}

function onDocMouseDown(e: MouseEvent) {
  const target = e.target as Node | null;
  if (!target) return;
  if (barRef.value?.contains(target) || recentPanelRef.value?.contains(target)) return;
  closeRecent();
}

function recentButtons(): HTMLButtonElement[] {
  return Array.from(
    recentPanelRef.value?.querySelectorAll<HTMLButtonElement>("[data-recent-item]") ?? [],
  );
}

function focusRecent(index: number): void {
  const buttons = recentButtons();
  if (!buttons.length) return;
  recentActive.value = (index + buttons.length) % buttons.length;
  buttons[recentActive.value]?.focus();
}

function onKeydown(e: KeyboardEvent): void {
  // Safari 可能先派发 compositionend 再派发确认 Enter；用事件时间戳窗口拦截，不用已弃用 keyCode。
  const confirmingImeEnter =
    e.key === "Enter" &&
    lastCompositionEndAt !== null &&
    Math.abs(e.timeStamp - lastCompositionEndAt) < 50;
  if (e.isComposing || confirmingImeEnter) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (!recentOpen.value) return;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    closeRecent();
    searchInput.value?.focus({ preventScroll: true });
    return;
  }
  if (e.key === "ArrowDown") {
    e.preventDefault();
    e.stopPropagation();
    focusRecent(recentActive.value + 1);
    return;
  }
  if (e.key === "ArrowUp") {
    e.preventDefault();
    e.stopPropagation();
    focusRecent(recentActive.value - 1);
    return;
  }
  if (e.key === "Enter" && e.target === searchInput.value && recentSearches.value.length) {
    e.preventDefault();
    e.stopPropagation();
    selectRecent(recentSearches.value[recentActive.value]);
  }
}

function selectRecent(item: RecentSearch): void {
  addRecentSearch(item.q, item.regex);
  emit("update:modelValue", item.q);
  emit("update:regexMode", item.regex);
  closeRecent();
  void nextTick(() => searchInput.value?.focus({ preventScroll: true }));
}

function onHelpOpen(): void {
  closeRecent();
}

onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onDocMouseDown, true);
  window.removeEventListener("resize", closeRecent);
  window.removeEventListener("scroll", onScroll, true);
});
</script>

<template>
  <div
    ref="barRef"
    class="flex min-w-0 items-center gap-1 rounded-lg border bg-gray-800 px-2 transition-colors"
    :class="
      regexMode
        ? 'border-amber-500/60 ring-1 ring-amber-500/60'
        : 'border-gray-600 focus-within:ring-2 focus-within:ring-blue-500'
    "
    @keydown="onKeydown"
  >
    <label :for="inputId" class="visually-hidden">{{ label ?? "搜索" }}</label>
    <span v-if="description" :id="descriptionId" class="visually-hidden">{{ description }}</span>
    <input
      :id="inputId"
      ref="searchInput"
      :value="modelValue"
      type="search"
      autocomplete="off"
      :placeholder="regexMode ? (regexPlaceholder ?? placeholder) : placeholder"
      :aria-describedby="description ? descriptionId : undefined"
      title="聚焦搜索 (Ctrl+F)"
      class="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm text-gray-200 placeholder-gray-500 focus:outline-none"
      @input="onInput"
      @compositionstart="onCompositionStart"
      @compositionend="onCompositionEnd"
      @click="openRecent"
    />
    <button
      v-if="modelValue"
      type="button"
      class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-700 hover:text-gray-200"
      title="清除搜索"
      aria-label="清除搜索"
      @click="clear"
    >
      ✕
    </button>
    <span class="h-5 w-px shrink-0 bg-gray-600"></span>
    <button
      type="button"
      class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-gray-700 hover:text-gray-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
      :class="recentOpen ? 'bg-gray-700 text-blue-300' : ''"
      :aria-label="'最近搜索'"
      :aria-expanded="recentOpen"
      :aria-controls="recentListId"
      title="最近搜索"
      @click="recentOpen ? closeRecent() : openRecent()"
    >
      <svg
        viewBox="0 0 24 24"
        class="h-4 w-4"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path stroke-linecap="round" d="M12 7v5l3 2" />
      </svg>
    </button>
    <button
      type="button"
      class="shrink-0 rounded-md px-2 py-1.5 font-mono text-xs transition-colors"
      :class="regexMode ? 'text-amber-300' : 'text-gray-400 hover:bg-gray-700 hover:text-gray-200'"
      :aria-pressed="regexMode"
      title="正则搜索（整词写 \bsole\b；不支持 (?=) (?<=)）"
      @click="emit('update:regexMode', !props.regexMode)"
    >
      .*
    </button>
    <SearchHelpPopover ref="helpRef" :scope="scope" :teleport="helpTeleport" @open="onHelpOpen" />
  </div>

  <Teleport to="body" :disabled="!helpTeleport">
    <div
      v-if="recentOpen"
      :id="recentListId"
      ref="recentPanelRef"
      role="group"
      aria-label="最近搜索"
      class="fixed overflow-hidden overscroll-contain rounded-lg border border-gray-700 bg-gray-800 shadow-lg"
      :style="{
        top: recentPos.top,
        left: recentPos.left,
        width: recentPos.width,
        maxHeight: recentPos.maxHeight,
        zIndex: helpTeleport ? ModalZ.contextMenu : undefined,
      }"
    >
      <div class="flex items-center justify-between border-b border-gray-700 px-3 py-2">
        <span class="text-xs font-medium text-gray-300">最近搜索</span>
        <button
          v-if="recentSearches.length"
          type="button"
          class="rounded px-2 py-1 text-xs text-gray-400 hover:bg-gray-700 hover:text-gray-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
          @click="clearRecentSearches"
        >
          清空全部
        </button>
      </div>
      <div
        data-recent-list
        class="max-h-[calc(18rem-2.5rem)] overflow-y-auto overscroll-contain p-1"
      >
        <p v-if="!recentSearches.length" class="px-2 py-4 text-center text-xs text-gray-500">
          暂无最近搜索
        </p>
        <div
          v-for="(item, i) in recentSearches"
          :key="item.q"
          class="flex items-center rounded-md hover:bg-gray-700/60"
          :class="i === recentActive ? 'bg-gray-700/60' : ''"
        >
          <button
            type="button"
            data-recent-item
            class="min-w-0 flex-1 truncate px-2 py-2 text-start text-sm text-gray-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-blue-500"
            @click="selectRecent(item)"
            @focus="recentActive = i"
          >
            {{ item.q }}
            <span v-if="item.regex" class="ms-1 font-mono text-[11px] text-amber-300">.*</span>
          </button>
          <button
            type="button"
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded text-gray-500 hover:bg-gray-700 hover:text-gray-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
            :aria-label="`删除最近搜索：${item.q}`"
            title="删除"
            @click="removeRecentSearch(item.q)"
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.visually-hidden {
  position: absolute;
  clip-path: inset(50%);
  overflow: hidden;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  white-space: nowrap;
}

/* 隐藏 type=search 的原生清除叉：统一由组内「✕」承担 */
input[type="search"]::-webkit-search-cancel-button {
  -webkit-appearance: none;
  appearance: none;
}
</style>
