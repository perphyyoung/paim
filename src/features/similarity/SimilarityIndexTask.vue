<script setup lang="ts">
/**
 * 全局索引任务进度层：弹窗形态对齐备份导入 / 导出，最小化后收成右下角悬浮条。
 * 状态源在 useIndexTask，设置面板关闭也不影响显示与控制。
 */
import { computed, onBeforeUnmount, onMounted } from "vue";
import CloseButton from "@/components/CloseButton.vue";
import { ModalZ } from "@/utils/modalZ";
import { useIndexTask } from "./useIndexTask";

const task = useIndexTask();
const dialogLabel = computed(() => `${task.title.value}进度`);

function onKeydown(e: KeyboardEvent) {
  if (!task.visible.value || e.key !== "Escape") return;
  e.preventDefault();
  e.stopPropagation();
  if (task.running.value) task.minimize();
  else task.close();
}

onMounted(() => document.addEventListener("keydown", onKeydown, true));
onBeforeUnmount(() => document.removeEventListener("keydown", onKeydown, true));
</script>

<template>
  <Teleport to="body">
    <!-- 最小化：整个界面右下角的悬浮条 -->
    <div
      v-if="task.minimized.value && task.phase.value !== 'idle'"
      role="status"
      class="fixed bottom-5 right-5 w-80 rounded-lg border px-3 py-2 shadow-lg border-gray-700 bg-gray-800"
      :style="{ zIndex: ModalZ.panelShellChild }"
    >
      <div class="flex items-center justify-between gap-2 text-xs">
        <span class="min-w-0 truncate text-gray-200">{{ task.title.value }}</span>
        <span class="shrink-0 tabular-nums text-gray-400">{{ task.percent.value }}%</span>
      </div>
      <progress
        class="mt-1.5 h-1.5 w-full accent-blue-600"
        :value="task.percent.value"
        max="100"
        :aria-label="`${dialogLabel}（已最小化）`"
      ></progress>
      <div class="mt-1.5 flex items-center justify-between gap-2 text-xs text-gray-400">
        <span class="min-w-0 truncate">{{ task.detailText() }}</span>
        <span class="flex shrink-0 items-center gap-1">
          <button
            v-if="task.running.value && !task.paused.value"
            type="button"
            class="rounded border px-1.5 py-0.5 border-gray-600 hover:bg-gray-700"
            :aria-label="`${task.title.value}：暂停`"
            @click="task.pause()"
          >
            暂停
          </button>
          <button
            v-else-if="task.running.value"
            type="button"
            class="rounded border px-1.5 py-0.5 border-gray-600 hover:bg-gray-700"
            :aria-label="`${task.title.value}：继续`"
            @click="task.resume()"
          >
            继续
          </button>
          <button
            type="button"
            class="rounded border px-1.5 py-0.5 border-gray-600 hover:bg-gray-700"
            :aria-label="`${task.title.value}：展开进度`"
            @click="task.expand()"
          >
            展开
          </button>
        </span>
      </div>
    </div>

    <!-- 完整进度 / 结果弹窗 -->
    <div
      v-else-if="task.visible.value"
      class="fixed inset-0 flex items-center justify-center bg-black/40"
      :style="{ zIndex: ModalZ.panelShellChild }"
      @click.self="task.running.value ? task.minimize() : task.close()"
    >
      <div
        role="dialog"
        aria-modal="true"
        :aria-label="dialogLabel"
        class="w-96 max-w-[90vw] rounded-lg border p-5 shadow-sm border-gray-700 bg-gray-800"
      >
        <div class="flex items-center justify-between gap-3">
          <h3 class="text-base font-semibold text-gray-100">{{ task.title.value }}</h3>
          <CloseButton
            :label="task.running.value ? '最小化' : '关闭'"
            @click="task.running.value ? task.minimize() : task.close()"
          />
        </div>

        <div v-if="task.phase.value === 'progress'" class="mt-4">
          <progress
            class="h-2 w-full accent-blue-600"
            :value="task.percent.value"
            max="100"
            :aria-label="dialogLabel"
          ></progress>
          <p class="mt-3 text-sm text-gray-200">
            {{ task.paused.value ? "已暂停" : "正在建立向量" }} · {{ task.detailText() }}
          </p>
          <p
            v-if="task.progress.value?.file_name"
            class="mt-1 truncate text-xs text-gray-500"
            :title="task.progress.value.file_name"
          >
            {{ task.progress.value.file_name }}
          </p>
          <div class="mt-4 grid grid-cols-3 gap-2">
            <button
              type="button"
              class="rounded-lg border py-2 text-sm transition-colors border-gray-600 text-gray-200 hover:bg-gray-700"
              :aria-label="`${task.title.value}：最小化`"
              @click="task.minimize()"
            >
              最小化
            </button>
            <button
              type="button"
              class="rounded-lg border py-2 text-sm transition-colors border-gray-600 text-gray-200 hover:bg-gray-700"
              :aria-label="`${task.title.value}：${task.paused.value ? '继续' : '暂停'}`"
              @click="task.paused.value ? task.resume() : task.pause()"
            >
              {{ task.paused.value ? "继续" : "暂停" }}
            </button>
            <button
              type="button"
              class="rounded-lg border py-2 text-sm transition-colors border-red-500/60 text-red-400 hover:bg-red-500/10"
              :aria-label="`${task.title.value}：取消索引`"
              @click="task.cancel()"
            >
              取消索引
            </button>
          </div>
        </div>

        <div v-else-if="task.phase.value === 'done' && task.summary.value" class="mt-4 text-sm">
          <p class="text-gray-200">
            {{
              task.summary.value.aborted
                ? "索引已中止"
                : `索引完成：成功 ${task.summary.value.indexed} ${task.unit.value}，失败 ${task.summary.value.failed} ${task.unit.value}`
            }}
          </p>
          <p class="mt-2 text-gray-400">
            共 {{ task.summary.value.total }} {{ task.unit.value }}，已建
            {{ task.summary.value.indexed }} {{ task.unit.value }}，失败
            {{ task.summary.value.failed }} {{ task.unit.value
            }}<template
              v-if="
                task.summary.value.total - task.summary.value.indexed - task.summary.value.failed >
                0
              "
              >，未处理
              {{
                task.summary.value.total - task.summary.value.indexed - task.summary.value.failed
              }}
              {{ task.unit.value }}</template
            >
          </p>
          <p v-if="task.summary.value.reason" class="mt-1 text-xs text-amber-400">
            {{ task.summary.value.reason }}
          </p>
          <button
            type="button"
            class="mt-4 w-full rounded-lg border py-2 text-sm border-gray-600 text-gray-200 hover:bg-gray-700"
            aria-label="关闭索引任务"
            @click="task.close()"
          >
            关闭
          </button>
        </div>

        <div v-else class="mt-4 text-sm">
          <p class="text-red-400">{{ task.error.value }}</p>
          <button
            type="button"
            class="mt-4 w-full rounded-lg border py-2 text-sm border-gray-600 text-gray-200 hover:bg-gray-700"
            aria-label="关闭索引任务"
            @click="task.close()"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
