<script setup lang="ts">
/**
 * 共享帮助浮层外壳：搜索说明与相似结果说明共用同一触发按钮、定位、Esc / 外部点击关闭与 z 层。
 * 内容由默认插槽给出；面板 id / 可访问名由调用方指定，e2e 按语义定位即可。
 */
import { onBeforeUnmount, ref } from "vue";
import { ModalZ } from "@/utils/modalZ";

const props = withDefaults(
  defineProps<{
    panelId: string;
    label: string;
    teleport?: boolean;
    /** 弹窗内帮助浮层用：第一次点外部只关帮助，不让点击穿透到父弹窗遮罩 */
    stopOutsideClick?: boolean;
    /** 设置面板内的帮助浮层需盖在 z-128 面板之上；默认仍用于普通页面 */
    zIndex?: number;
  }>(),
  { teleport: true, stopOutsideClick: false, zIndex: ModalZ.contextMenu },
);

const emit = defineEmits<{ (e: "open"): void; (e: "close"): void }>();

const PANEL_MARGIN = 8;

const open = ref(false);
const btnRef = ref<HTMLButtonElement | null>(null);
const panelRef = ref<HTMLElement | null>(null);
const pos = ref({ top: "0px", left: "0px" });

function openPanel() {
  const rect = btnRef.value?.getBoundingClientRect();
  if (!rect) return;
  // 宽度 = 半屏（与面板 class 的 w-[50vw] 一致）；中线对齐按钮，再夹进视口
  const width = Math.min(Math.round(window.innerWidth / 2), window.innerWidth - 2 * PANEL_MARGIN);
  const left = Math.min(
    Math.max(PANEL_MARGIN, rect.left + rect.width / 2 - width / 2),
    Math.max(PANEL_MARGIN, window.innerWidth - width - PANEL_MARGIN),
  );
  pos.value = { top: `${rect.bottom + 6}px`, left: `${left}px` };
  open.value = true;
  emit("open");
  document.addEventListener("click", onDocClick, true);
  document.addEventListener("keydown", onKeydown, true);
  window.addEventListener("resize", close);
  window.addEventListener("scroll", close);
}

function close() {
  if (!open.value) return;
  open.value = false;
  emit("close");
  document.removeEventListener("click", onDocClick, true);
  document.removeEventListener("keydown", onKeydown, true);
  window.removeEventListener("resize", close);
  window.removeEventListener("scroll", close);
}

function toggle() {
  if (open.value) close();
  else openPanel();
}

function onDocClick(e: MouseEvent) {
  const target = e.target as Node | null;
  if (!target) return;
  if (btnRef.value?.contains(target) || panelRef.value?.contains(target)) return;
  if (props.stopOutsideClick) e.stopPropagation();
  close();
}

function onKeydown(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  // 帮助浮层在 modal dialog 内时，必须阻止 Escape 的原生默认行为，否则外层 dialog 会一起关闭。
  e.preventDefault();
  e.stopPropagation();
  close();
}

onBeforeUnmount(close);

defineExpose({ close });
</script>

<template>
  <button
    ref="btnRef"
    type="button"
    class="h-7 w-7 shrink-0 rounded-md text-center font-mono text-xs transition-colors"
    :class="
      open
        ? 'bg-amber-500/20 text-amber-300'
        : 'text-gray-400 hover:bg-gray-700 hover:text-gray-200'
    "
    :aria-label="label"
    :aria-controls="panelId"
    :aria-expanded="open"
    :title="label"
    @click="toggle"
  >
    ?
  </button>

  <Teleport to="body" :disabled="!teleport">
    <div
      v-if="open"
      :id="panelId"
      ref="panelRef"
      role="dialog"
      :aria-label="label"
      class="fixed max-h-[70vh] w-[50vw] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border p-4 text-xs leading-5 shadow-lg border-gray-700 bg-gray-800"
      :style="{
        top: pos.top,
        left: pos.left,
        zIndex: teleport ? props.zIndex : undefined,
      }"
    >
      <slot />
    </div>
  </Teleport>
</template>
