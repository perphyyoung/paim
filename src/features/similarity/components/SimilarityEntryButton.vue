<script setup lang="ts">
/**
 * 详情页相似度检索入口的共享展示按钮：只收口视觉与语义，不改变查询逻辑。
 * 可点态用靛蓝实心底 + 白图标；图标 currentColor 继承按钮文字色，禁用态保留灰底虚线与斜杠。
 */
import { computed } from "vue";
import SimilarityIcon from "@/components/SimilarityIcon.vue";

const props = withDefaults(
  defineProps<{
    label: string;
    enabled: boolean;
    variant?: "field" | "overlay";
    size?: "sm" | "md";
  }>(),
  { variant: "field", size: "sm" },
);

const DISABLED_TITLE = "未建立向量，请在设置页增量索引后检索";
const title = computed(() => (props.enabled ? props.label : DISABLED_TITLE));
const rootClass = computed(() => [
  props.size === "md" ? "h-7 w-7" : "h-6 w-6",
  props.enabled
    ? "border-indigo-500 bg-indigo-600 text-white hover:border-indigo-400 hover:bg-indigo-500 hover:text-white active:translate-y-px"
    : `cursor-not-allowed border-dashed border-gray-700 ${
        props.variant === "overlay" ? "bg-gray-900/70" : "bg-gray-800/60"
      } text-gray-600`,
]);
</script>

<template>
  <button
    type="button"
    class="similarity-entry inline-flex items-center justify-center rounded border transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
    :class="rootClass"
    :title="title"
    :aria-label="label"
    :aria-disabled="enabled ? 'false' : 'true'"
  >
    <SimilarityIcon class="h-4 w-4" />
  </button>
</template>

<style scoped>
.similarity-entry[aria-disabled="true"]::after {
  content: "";
  position: absolute;
  inset-block-start: 50%;
  inset-inline-start: 50%;
  inline-size: 70%;
  block-size: 1px;
  background-color: currentColor;
  transform: translate(-50%, -50%) rotate(-45deg);
  pointer-events: none;
}
</style>
