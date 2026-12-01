<script setup lang="ts">
/**
 * 实体选择器公共外壳：提示词详情的「图像选择界面」与笔记「添加引用」共用。
 * 只管弹窗、筛选栏、网格、选中态和底部操作；数据加载与确认语义由调用方保留。
 */
import SearchableSelect from "@/components/SearchableSelect.vue";
import SortGroup from "@/components/SortGroup.vue";
import { ModalZ } from "@/utils/modalZ";
import type { PickerTab, PickerView } from "./types";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    tabs: PickerTab[];
    activeTab: string;
    views: PickerView[];
    selectedKeys: Set<string>;
    loading: boolean;
    emptyText: string;
    infoText: string;
    confirmLabel: string;
    keyword: string;
    tag: string;
    tags: string[];
    sortBy: string;
    desc: boolean;
    filterDisabled?: boolean;
    confirmDisabled?: boolean;
    zIndex?: number;
    filterPanelZIndex?: number;
  }>(),
  {
    filterDisabled: false,
    confirmDisabled: false,
    zIndex: ModalZ.baseModal,
    filterPanelZIndex: undefined,
  },
);

const emit = defineEmits<{
  (e: "close"): void;
  (e: "confirm"): void;
  (e: "toggle", key: string): void;
  (e: "update:activeTab", value: string): void;
  (e: "update:keyword", value: string): void;
  (e: "update:tag", value: string): void;
  (e: "update:sortBy", value: string): void;
  (e: "toggleDesc"): void;
}>();

const active = () => props.tabs.find((tab) => tab.key === props.activeTab) ?? props.tabs[0];
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 flex items-center justify-center bg-black/40"
      :style="{ zIndex }"
      @click.self="emit('close')"
    >
      <div
        role="dialog"
        :aria-label="title"
        class="flex h-[85vh] w-[90vw] max-h-[calc(100vh-80px)] max-w-[calc(100vw-80px)] flex-col rounded-lg border border-gray-700 bg-gray-800 shadow-sm"
      >
        <div class="flex items-center gap-3 border-b border-gray-700 px-4 py-3">
          <h3 class="shrink-0 text-base font-semibold text-gray-100">{{ title }}</h3>

          <div v-if="tabs.length > 1" class="flex shrink-0 items-center gap-1">
            <button
              v-for="tab in tabs"
              :key="tab.key"
              type="button"
              class="rounded-md px-3 py-1.5 text-sm"
              :class="
                activeTab === tab.key ? 'bg-blue-600 text-white' : 'text-gray-300 hover:bg-gray-700'
              "
              :aria-pressed="activeTab === tab.key"
              @click="emit('update:activeTab', tab.key)"
            >
              {{ tab.label }}
            </button>
          </div>

          <fieldset
            :disabled="filterDisabled"
            aria-label="筛选"
            class="m-0 flex min-w-0 flex-1 items-center gap-2 border-0 p-0 disabled:opacity-40"
          >
            <input
              :value="keyword"
              type="search"
              class="min-w-0 flex-1 rounded-lg border border-gray-600 bg-gray-800 px-3 py-1.5 text-sm text-gray-200 placeholder-gray-500"
              :placeholder="active()?.searchPlaceholder ?? '搜索'"
              @input="emit('update:keyword', ($event.target as HTMLInputElement).value)"
            />
            <SearchableSelect
              class="min-w-0 flex-1"
              :model-value="tag"
              :options="tags"
              :z-index="filterPanelZIndex"
              placeholder="所有标签"
              empty-text="没有匹配的标签"
              @update:model-value="emit('update:tag', $event)"
            />
            <SortGroup
              class="min-w-0 flex-1"
              :model-value="sortBy"
              :options="active()?.sortOptions ?? []"
              :desc="desc"
              @update:model-value="emit('update:sortBy', $event)"
              @toggle-order="emit('toggleDesc')"
            />
          </fieldset>

          <button
            type="button"
            class="shrink-0 rounded px-2 py-1 text-gray-400 hover:bg-gray-700"
            title="关闭"
            @click="emit('close')"
          >
            ✕
          </button>
        </div>

        <div class="min-h-0 flex-1 overflow-auto p-4">
          <div
            v-if="loading"
            class="flex h-full flex-col items-center justify-center p-8 text-center text-sm text-gray-400"
          >
            加载中...
          </div>
          <div
            v-else-if="views.length === 0"
            class="flex h-full flex-col items-center justify-center p-8 text-center text-sm text-gray-400"
          >
            {{ emptyText }}
          </div>
          <ul
            v-else
            :class="
              active()?.layout === 'rows'
                ? 'grid grid-cols-2 gap-3'
                : 'grid grid-cols-6 gap-2 xl:grid-cols-8'
            "
          >
            <li v-for="view in views" :key="view.id" class="min-w-0">
              <button
                type="button"
                class="relative block w-full cursor-pointer overflow-hidden rounded-lg border text-left"
                :class="
                  selectedKeys.has(view.id)
                    ? 'border-blue-500 ring-2 ring-blue-500/60'
                    : 'border-gray-700 hover:border-blue-300'
                "
                :aria-label="view.ariaLabel"
                :aria-pressed="selectedKeys.has(view.id)"
                @click="emit('toggle', view.id)"
              >
                <slot name="item-extra" :item="view"></slot>

                <template v-if="active()?.layout === 'rows'">
                  <div class="flex min-w-0 items-center gap-3 px-3 py-2 pr-8">
                    <img
                      v-if="view.thumbUrl"
                      :src="view.thumbUrl"
                      :alt="view.thumbAlt ?? ''"
                      class="h-16 w-16 shrink-0 rounded object-cover"
                      decoding="async"
                    />
                    <div
                      v-else
                      class="h-16 w-16 shrink-0 rounded bg-gray-900"
                      aria-hidden="true"
                    ></div>
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-sm font-medium text-gray-100">{{ view.title }}</p>
                      <p class="mt-1 line-clamp-2 whitespace-pre-wrap text-xs text-gray-400">
                        {{ view.subtitle }}
                      </p>
                    </div>
                  </div>
                </template>

                <template v-else>
                  <img
                    v-if="view.thumbUrl"
                    :src="view.thumbUrl"
                    :alt="view.thumbAlt ?? view.fileName ?? ''"
                    :title="view.fileName"
                    class="aspect-square w-full object-cover"
                    decoding="async"
                  />
                  <div
                    v-else
                    class="flex aspect-square w-full items-center justify-center bg-gray-900 text-xs text-gray-400"
                  >
                    无缩略图
                  </div>
                  <div class="truncate bg-black/60 px-1 py-0.5 text-[10px] text-white">
                    {{ view.fileName }}
                  </div>
                </template>

                <span
                  v-if="selectedKeys.has(view.id)"
                  class="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[10px] font-semibold text-white shadow-sm"
                  aria-hidden="true"
                >
                  ✓
                </span>
              </button>
            </li>
          </ul>
        </div>

        <div class="flex items-center gap-3 border-t border-gray-700 px-4 py-3">
          <span class="min-w-0 flex-1 truncate text-sm text-gray-400" :title="infoText">
            {{ infoText }}
          </span>
          <div class="flex shrink-0 flex-wrap items-center justify-end gap-2">
            <slot name="extra-actions"></slot>
            <span class="mx-1 h-5 w-px bg-gray-700" aria-hidden="true"></span>
            <button
              type="button"
              class="min-w-20 rounded-lg border border-gray-600 px-4 py-2 text-sm text-gray-200 hover:bg-gray-700"
              @click="emit('close')"
            >
              取消
            </button>
            <button
              type="button"
              class="min-w-20 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="confirmDisabled"
              @click="emit('confirm')"
            >
              {{ confirmLabel }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
