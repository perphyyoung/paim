<script setup lang="ts">
/**
 * 卡片悬停原图预览的浮层宿主（App 挂一次）。
 *
 * 状态与排期在 `utils/cardHoverPreview.ts`（MediaCard 起计时/取消），本组件只：
 * 1. 把全局状态透传给 ImagePreviewOverlay；
 * 2. 绑定「滚动 / 拖拽 / resize / 失焦 / Esc」即关闭——浮层 fixed 定位，页面一滚就会与卡片错位；
 *    Esc 先关预览，不连带关闭下层弹窗。
 *
 * e2e 按 `role="figure"` + `aria-label="原图预览"` 定位（见 e2e/33）。
 */
import { onBeforeUnmount, onMounted } from "vue";
import ImagePreviewOverlay from "@/components/ImagePreviewOverlay.vue";
import {
  cardHoverPreviewFailed,
  cardHoverPreviewLoading,
  cardHoverPreviewMaxWidth,
  cardHoverPreviewPlacement,
  cardHoverPreviewPos,
  cardHoverPreviewUrl,
  cardHoverPreviewVisible,
  closeCardHoverPreview,
} from "@/utils/cardHoverPreview";

function onAnyScroll() {
  closeCardHoverPreview();
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key !== "Escape" || !cardHoverPreviewVisible.value) return;
  e.preventDefault();
  // 同一捕获目标上的其他监听（相似结果页 Esc）也必须停掉：本次 Esc 只关预览。
  e.stopImmediatePropagation();
  closeCardHoverPreview();
}

onMounted(() => {
  // capture：页面内的滚动容器（虚拟网格 / 详情弹窗）不冒泡到 window，必须捕获阶段拦
  window.addEventListener("scroll", onAnyScroll, true);
  window.addEventListener("dragstart", onAnyScroll, true);
  window.addEventListener("resize", onAnyScroll);
  window.addEventListener("blur", onAnyScroll);
  window.addEventListener("keydown", onKeydown, true);
});

onBeforeUnmount(() => {
  window.removeEventListener("scroll", onAnyScroll, true);
  window.removeEventListener("dragstart", onAnyScroll, true);
  window.removeEventListener("resize", onAnyScroll);
  window.removeEventListener("blur", onAnyScroll);
  window.removeEventListener("keydown", onKeydown, true);
  closeCardHoverPreview();
});
</script>

<template>
  <ImagePreviewOverlay
    :visible="cardHoverPreviewVisible"
    :src="cardHoverPreviewUrl"
    alt="原图预览"
    :loading="cardHoverPreviewLoading"
    :failed="cardHoverPreviewFailed"
    :left="cardHoverPreviewPos.left"
    :top="cardHoverPreviewPos.top"
    :placement="cardHoverPreviewPlacement"
    :max-width="cardHoverPreviewMaxWidth"
  />
</template>
