<script setup lang="ts">
/**
 * BatchActionBar - 通用底部批量操作工具栏（供图像/提示词等页面复用）。
 * 形态参考 pm 的批量工具栏：固定底部居中、深色半透明 + 模糊、上滑动画。
 * 仅负责 UI 展示与事件派发，业务逻辑由父组件处理；添加标签弹窗内置于此。
 */
import { nextTick, ref, watch } from "vue";
import TagAutocompleteInput from "@/features/tag/components/TagAutocompleteInput.vue";
import { ModalZ } from "@/utils/modalZ";

export type BatchAction = "selectAll" | "invert" | "addTag" | "favorite" | "delete" | "cancel";

const props = withDefaults(
  defineProps<{
    open: boolean;
    count: number;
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
    <!-- 底部工具栏 -->
    <div
      v-if="open"
      class="fixed bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-4 rounded-xl bg-[rgba(30,30,40,0.95)] px-4 py-2.5 shadow-2xl backdrop-blur-md"
      :style="{ zIndex: ModalZ.batchActionBar }"
    >
      <span class="whitespace-nowrap text-[13px] text-white/80"> 已选择 {{ count }} 项 </span>
      <div class="flex items-center gap-1.5">
        <button
          v-if="has('selectAll')"
          type="button"
          class="rounded px-3 py-1.5 text-[13px] text-white/90 transition-colors hover:bg-white/20"
          @click="emit('select-all')"
        >
          全选
        </button>
        <button
          v-if="has('invert')"
          type="button"
          class="rounded px-3 py-1.5 text-[13px] text-white/90 transition-colors hover:bg-white/20"
          @click="emit('invert')"
        >
          反选
        </button>
        <button
          v-if="has('addTag')"
          type="button"
          class="rounded bg-blue-600 px-3 py-1.5 text-[13px] text-white transition-colors hover:bg-blue-500"
          @click="openTagDialog"
        >
          添加标签
        </button>
        <button
          v-if="has('favorite')"
          type="button"
          class="rounded bg-blue-600 px-3 py-1.5 text-[13px] text-white transition-colors hover:bg-blue-500"
          @click="emit('favorite')"
        >
          切换收藏
        </button>
        <button
          v-if="has('delete')"
          type="button"
          class="rounded bg-red-500/25 px-3 py-1.5 text-[13px] text-red-300 transition-colors hover:bg-red-500/35"
          @click="emit('delete')"
        >
          删除到回收站
        </button>
        <button
          v-if="has('cancel')"
          type="button"
          class="rounded px-3 py-1.5 text-[13px] text-white/60 transition-colors hover:bg-white/10"
          @click="emit('cancel')"
        >
          取消
        </button>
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
