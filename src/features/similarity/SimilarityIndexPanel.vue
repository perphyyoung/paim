<script setup lang="ts">
// 相似度索引面板：只保留本表状态、动作与必须常驻的混维告警。
// 进度、暂停 / 恢复、取消、最小化由全局 useIndexTask 管理，设置面板关闭也不中断。
import { computed, onMounted, ref, watch } from "vue";
import ConfirmDialog from "@/components/ConfirmDialog.vue";
import { useConfirm } from "@/components/useConfirm";
import { useToast } from "@/components/useToast";
import type { IndexPanelApi, IndexStatusLike } from "./indexPanel";
import { useIndexTask } from "./useIndexTask";
import { markPageStale } from "@/utils/crossPageCache";

const props = defineProps<{ api: IndexPanelApi }>();
const task = useIndexTask();
const { showToast } = useToast();
const {
  confirmOpen,
  confirmTitle,
  confirmMessage,
  confirmText,
  confirmDanger,
  ask,
  cancelConfirm,
  confirmAction,
} = useConfirm();

const status = ref<IndexStatusLike | null>(null);

async function loadStatus() {
  try {
    status.value = await props.api.status();
  } catch (e) {
    showToast(String(e), "error");
  }
}

onMounted(loadStatus);
// 任务结束后只有 revision 变化：面板只重拉本表状态，不接管进度事件
watch(
  () => task.revision.value,
  () => void loadStatus(),
);

const statusText = computed(() => {
  const s = status.value;
  if (!s) return "读取中…";
  const base = `${s.indexed} / ${s.total} ${props.api.unit}已建立向量`;
  if (s.indexed === 0 || s.dims.length === 0) return base;
  if (s.dims.length === 1) return `${base}（维度 ${s.dims[0].dim}）`;
  const dist = s.dims.map((d) => `${d.dim}：${d.count} ${props.api.unit}`).join("，");
  return `${base}（维度 ${dist}）`;
});

const multiDim = computed(() => (status.value?.dims.length ?? 0) > 1);

/// 增量索引：先确认（仅统计待处理条数；无待处理时直接提示，不弹框）
function requestIncremental() {
  if (task.running.value) return;
  const s = status.value;
  if ((s?.dims.length ?? 0) > 1) {
    showToast("库里存在多种维度的向量，暂不能增量索引——处理方式见下方提示", "warning");
    return;
  }
  const pending = (s?.total ?? 0) - (s?.indexed ?? 0);
  if (pending <= 0) {
    showToast(`没有待建立向量的${props.api.label}（如需重算请用「全量重建」）`, "info");
    return;
  }
  ask(
    `将为 ${pending} ${props.api.unit}未建立向量的${props.api.label}生成向量（已有向量不受影响）。过程中可离开本页，任务会在右下角继续显示。`,
    { title: "增量索引", confirmText: "开始" },
    () => task.start(props.api, "Incremental"),
  );
}

/// 全量重建：会先清空已有向量，属破坏性操作
function requestFullRebuild() {
  if (task.running.value) return;
  const s = status.value;
  ask(
    `将先清空现有 ${s?.indexed ?? 0} 条向量，再为全部 ${s?.total ?? 0} ${props.api.unit}${props.api.label}重新生成；期间相似检索结果不完整。` +
      `换 embedding 模型或改了${props.api.rebuildHint}后需要重建。`,
    { title: "全量重建", confirmText: "重建", danger: true },
    () => task.start(props.api, "Full"),
  );
}

/// 清空：删除全部向量（不影响原始数据）
function requestClear() {
  if (task.running.value) return;
  const n = status.value?.indexed ?? 0;
  if (n <= 0) {
    showToast("当前没有向量", "info");
    return;
  }
  ask(
    `将删除全部 ${n} 条向量（${props.api.clearHint}）；之后需重新建立索引才能检索。`,
    { title: "清空向量索引", confirmText: "清空", danger: true },
    () => clearIndex(),
  );
}

async function clearIndex() {
  try {
    const n = await props.api.clear();
    markPageStale(props.api.pageKey);
    showToast(`已清空 ${n} 条向量`, "success");
  } catch (e) {
    showToast(String(e), "error");
  } finally {
    await loadStatus();
  }
}

/// 按维度清空：换模型后只清旧维度再增量，不重建整表
function requestClearDim(dim: number, count: number) {
  if (task.running.value) return;
  ask(
    `将删除维度 ${dim} 的 ${count} ${props.api.unit}向量（${props.api.clearHint}），其余维度的向量不受影响。` +
      `清掉后点「增量索引」即可用当前模型重建这些${props.api.label}。`,
    { title: `清空维度 ${dim}`, confirmText: "清空", danger: true },
    () => clearDim(dim),
  );
}

async function clearDim(dim: number) {
  try {
    const n = await props.api.clearDim(dim);
    markPageStale(props.api.pageKey);
    showToast(`已清空维度 ${dim} 的 ${n} ${props.api.unit}向量`, "success");
  } catch (e) {
    showToast(String(e), "error");
  } finally {
    await loadStatus();
  }
}
</script>

<template>
  <div class="flex items-center justify-between gap-3 py-3">
    <div class="min-w-0">
      <dt class="text-gray-400">{{ api.title }}</dt>
      <dd class="truncate text-sm text-gray-500" :title="statusText">{{ statusText }}</dd>
    </div>
    <div class="flex shrink-0 items-center gap-2">
      <button
        type="button"
        class="rounded border px-3 py-1 text-sm transition-colors border-gray-600 text-gray-200 hover:bg-gray-700 disabled:opacity-50"
        :disabled="task.running.value"
        :aria-label="`${api.title}：增量索引`"
        title="增量索引"
        @click="requestIncremental"
      >
        增量索引
      </button>
      <button
        type="button"
        class="rounded border px-3 py-1 text-sm transition-colors border-gray-600 text-gray-200 hover:bg-gray-700 disabled:opacity-50"
        :disabled="task.running.value"
        :aria-label="`${api.title}：全量重建`"
        title="全量重建"
        @click="requestFullRebuild"
      >
        全量重建
      </button>
      <button
        type="button"
        class="rounded border px-3 py-1 text-sm text-gray-200 transition-colors border-gray-600 hover:bg-gray-700 disabled:opacity-50"
        :disabled="task.running.value"
        :aria-label="`${api.title}：清空索引`"
        title="清空索引"
        @click="requestClear"
      >
        清空
      </button>
    </div>
  </div>

  <!-- 混维是必须持续可见的告警，带清旧维度入口；其余进度与结果统一在全局任务层 -->
  <div
    v-if="multiDim"
    class="mb-2 rounded border px-3 py-2 text-xs border-amber-500/40 bg-amber-500/5 text-amber-400"
  >
    <p>库里存在多种维度的向量，检索只会用到同一维度的向量；请清掉旧维度后点「增量索引」。</p>
    <div class="mt-2 flex flex-wrap gap-2">
      <button
        v-for="d in status?.dims ?? []"
        :key="d.dim"
        type="button"
        class="rounded border px-2 py-0.5 transition-colors border-red-500/60 text-red-400 hover:bg-red-500/10 disabled:opacity-50"
        :disabled="task.running.value"
        :aria-label="`${api.title}：清空维度 ${d.dim} 的向量`"
        :title="`清空维度 ${d.dim}`"
        @click="requestClearDim(d.dim, d.count)"
      >
        清空维度 {{ d.dim }}（{{ d.count }} {{ api.unit }}）
      </button>
    </div>
  </div>

  <ConfirmDialog
    :open="confirmOpen"
    :title="confirmTitle"
    :message="confirmMessage"
    :confirm-text="confirmText"
    :danger="confirmDanger"
    @confirm="confirmAction"
    @cancel="cancelConfirm"
  />
</template>
