<script setup lang="ts">
// 相似度设置页面：从「设置面板的相似度页签」独立出来，入口在侧栏底部、通用设置的上方一格。
// 独占一页（与 SettingsView 平级），壳由 App.vue 的 PanelShell 提供；
// 内容沿用 SimilaritySection 整块（服务地址 / 连通性测试 / 索引并发 + 图像与提示词两个索引分组）。
//
// 面板高度上限 + 内容区自滚：反馈槽从首帧就预留固定高度，异步状态不再改变面板尺寸；
// 内容短时按内容撑高，避免底部固定空白；内容长时只滚内部，不让整页高度跳变。
// 附加说明收在右上关闭钮左侧的帮助浮层里，页面只留参数、状态与操作。
import SimilaritySection from "@/features/similarity/SimilaritySection.vue";
import SimilaritySettingsHelpPopover from "@/features/similarity/SimilaritySettingsHelpPopover.vue";
</script>

<template>
  <section
    class="flex max-h-[80vh] flex-col rounded-lg border p-6 shadow-sm border-gray-700 bg-gray-800"
  >
    <div class="mb-4 flex h-7 shrink-0 items-center">
      <h2 class="text-lg font-semibold text-gray-100">相似度设置</h2>
    </div>
    <div class="absolute right-12 top-3 z-10"><SimilaritySettingsHelpPopover /></div>
    <div class="min-h-0 flex-1 overflow-y-auto">
      <SimilaritySection />
    </div>
  </section>
</template>
