<script setup lang="ts">
/**
 * 快捷标签按钮：详情标签输入框下方、批量添加标签弹窗内共用。
 * 只提供点击添加；无删除 / 改名入口。
 */
import type { TagDomain } from "@/bindings";
import { quickTags } from "../quickTags";

const props = defineProps<{
  domain: TagDomain;
  ownedNames?: Set<string>;
}>();

const emit = defineEmits<{ (e: "add", name: string): void }>();

function isOwned(name: string): boolean {
  return props.ownedNames?.has(name) ?? false;
}

function onClick(name: string): void {
  if (isOwned(name)) return;
  emit("add", name);
}
</script>

<template>
  <div
    v-if="quickTags[domain].value.length"
    role="group"
    aria-label="快捷标签"
    class="mt-2 flex flex-wrap gap-1"
  >
    <button
      v-for="name in quickTags[domain].value"
      :key="name"
      type="button"
      class="max-w-40 truncate rounded border px-2 py-1 text-xs transition-colors border-gray-600 text-gray-300 hover:bg-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
      :class="isOwned(name) ? 'opacity-50' : ''"
      :aria-label="`添加快捷标签：${name}`"
      :aria-disabled="isOwned(name)"
      :title="name"
      @click="onClick(name)"
    >
      {{ name }}
    </button>
  </div>
</template>
