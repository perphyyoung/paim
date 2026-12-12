<script setup lang="ts">
/**
 * 弹窗 / 面板右上关闭按钮：统一详情页无边框灰色 ✕ 样式。
 * 调用方只通过 class 控制定位与尺寸；title / aria-label 由本组件统一提供。
 */
import { ref } from "vue";

const props = withDefaults(
  defineProps<{
    /** title 文案；默认「关闭」，保持现有 e2e getByTitle 定位不变 */
    label?: string;
    /** 可访问名；上下文按钮可覆盖（如「关闭图像高度面板」） */
    ariaLabel?: string;
    disabled?: boolean;
  }>(),
  { label: "关闭", ariaLabel: undefined, disabled: false },
);

const emit = defineEmits<{ (e: "click", event: MouseEvent): void }>();
const btnRef = ref<HTMLButtonElement | null>(null);

function onClick(e: MouseEvent) {
  if (props.disabled) return;
  emit("click", e);
}

function focus(options?: FocusOptions) {
  btnRef.value?.focus(options);
}

defineExpose({ focus });
</script>

<template>
  <button
    ref="btnRef"
    type="button"
    class="inline-flex items-center justify-center rounded px-2 py-1 text-gray-400 transition-colors hover:bg-gray-700 hover:text-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-gray-400"
    :title="label"
    :aria-label="ariaLabel ?? label"
    :disabled="disabled"
    @click="onClick"
  >
    ✕
  </button>
</template>
