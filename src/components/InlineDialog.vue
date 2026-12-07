<script setup lang="ts">
/**
 * InlineDialog - 弹窗内嵌子对话框（标签管理的输入/确认、图像详情的新建提示词等共用）。
 * 层级 ModalZ.inlineDialog：盖过 ModalZ.baseModal 业务弹窗，低于右键菜单本体 ModalZ.contextMenu。
 * 内容由 slot 提供，底部固定「取消 / 确定」。
 *
 * 宽度只有两档（`size`）：`sm`（默认，w-80）给标签名这类单行输入；
 * `lg`（w-[560px]）给长文本输入——与独立的新建提示词弹窗 NewPromptModal 同宽，
 * 两处的宽度是刻意保持一致的，改宽时请一并修改（NewPromptModal 的 w-[560px]）。
 */
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import { ModalZ } from "@/utils/modalZ";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    confirmText?: string;
    confirmDisabled?: boolean;
    danger?: boolean;
    closeOnOverlay?: boolean;
    size?: "sm" | "lg";
  }>(),
  { closeOnOverlay: true, size: "sm" },
);
const emit = defineEmits<{ (e: "close"): void; (e: "confirm"): void }>();

const cancelButton = ref<HTMLButtonElement | null>(null);
let previousFocus: HTMLElement | null = null;

function onKeydown(e: KeyboardEvent): void {
  if (!props.open || e.key !== "Escape") return;
  e.preventDefault();
  // 只关闭本层，Esc 不穿透到下层业务弹窗。
  e.stopPropagation();
  emit("close");
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      previousFocus = document.activeElement as HTMLElement | null;
      document.addEventListener("keydown", onKeydown, true);
      await nextTick();
      // 危险确认：焦点默认放安全动作。
      if (props.danger) cancelButton.value?.focus({ preventScroll: true });
    } else {
      document.removeEventListener("keydown", onKeydown, true);
      previousFocus?.focus({ preventScroll: true });
      previousFocus = null;
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => document.removeEventListener("keydown", onKeydown, true));
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 flex items-center justify-center bg-black/40"
      :style="{ zIndex: ModalZ.inlineDialog }"
      @click.self="closeOnOverlay && emit('close')"
    >
      <div
        role="dialog"
        aria-modal="true"
        :aria-label="title"
        class="max-w-[90vw] rounded-lg border border-gray-700 bg-gray-800 p-4 shadow-lg"
        :class="size === 'lg' ? 'w-[560px]' : 'w-80'"
      >
        <h3 class="mb-3 text-center text-base font-semibold text-gray-100">{{ title }}</h3>
        <slot />
        <div class="mt-3">
          <slot name="actions">
            <div class="grid grid-cols-2 gap-2">
              <button
                ref="cancelButton"
                type="button"
                class="rounded-lg border border-gray-600 py-2 text-sm text-gray-200 transition-colors hover:bg-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
                @click="emit('close')"
              >
                取消
              </button>
              <button
                type="button"
                :class="
                  danger
                    ? 'rounded-lg bg-red-600 py-2 text-sm font-medium text-white transition-colors hover:bg-red-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'
                    : 'rounded-lg bg-blue-600 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 disabled:cursor-not-allowed disabled:opacity-50'
                "
                :disabled="confirmDisabled"
                @click="emit('confirm')"
              >
                {{ confirmText ?? "确定" }}
              </button>
            </div>
          </slot>
        </div>
      </div>
    </div>
  </Teleport>
</template>
