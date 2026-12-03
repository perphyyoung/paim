<script setup lang="ts">
// 搜索结果内联高亮：命中片段用原生 <mark>，不拼 HTML、不引入交互。
import type { SearchSegment } from "@/features/note/noteSearchHighlight";

defineProps<{ segments: SearchSegment[] }>();
</script>

<template>
  <template v-for="(seg, i) in segments" :key="i">
    <mark v-if="seg.hit" class="rounded-sm bg-amber-300/80 px-0.5 font-medium text-gray-900">{{
      seg.text
    }}</mark>
    <template v-else>{{ seg.text }}</template>
  </template>
</template>
