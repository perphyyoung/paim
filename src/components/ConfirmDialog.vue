<script setup lang="ts">
/**
 * ConfirmDialog - 通用确认弹窗（替代 window.confirm）。
 * 标题居中，底部「取消/确定」按钮水平均分，遵循项目对话框风格。
 */
import { ModalZ } from "@/utils/modalZ";

withDefaults(
  defineProps<{
    open: boolean;
    title?: string;
    message?: string;
    confirmText?: string;
    danger?: boolean;
    warning?: boolean;
  }>(),
  {
    title: "确认",
    message: "",
    confirmText: "确定",
    danger: false,
    warning: false,
  },
);

const emit = defineEmits<{
  (e: "confirm"): void;
  (e: "cancel"): void;
}>();
</script>

<template>
  <!-- ModalZ.panelShellChild：面板内子窗口层 —— 须高于设置面板（ModalZ.panelShell）与全部业务弹窗，低于 ModalZ.toast -->
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 flex items-center justify-center bg-black/40"
      :style="{ zIndex: ModalZ.panelShellChild }"
      @click.self="emit('cancel')"
    >
      <div
        class="w-80 max-w-[90vw] rounded-lg border p-4 shadow-sm border-gray-700 bg-gray-800"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
      >
        <h3 class="text-center text-base font-semibold text-gray-100">
          {{ title }}
        </h3>
        <p v-if="message" class="mt-3 text-center text-sm text-gray-300">
          {{ message }}
        </p>
        <div class="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            class="rounded-lg border py-2 text-sm transition-colors border-gray-600 text-gray-200 hover:bg-gray-700"
            @click="emit('cancel')"
          >
            取消
          </button>
          <button
            type="button"
            class="rounded-lg py-2 text-sm transition-colors"
            :class="
              danger
                ? 'bg-red-600 text-white hover:bg-red-500'
                : warning
                  ? 'bg-amber-500 text-gray-900 hover:bg-amber-400'
                  : 'bg-blue-600 text-white hover:bg-blue-500'
            "
            @click="emit('confirm')"
          >
            {{ confirmText }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
