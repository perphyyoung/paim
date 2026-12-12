<script setup lang="ts">
// 相似度索引面板：状态 + （增量索引 / 全量重建 / 清空）+ 进度条 + 上次摘要。
// 图像与提示词共用本组件，差异（命令 / 事件 / 文案）由父组件按 `api` 注入。
// 进度既可订阅也可查询：事件不重放，离开本页期间推送的增量会丢，挂载时用快照命令取回后端任务状态，
// 从而恢复进度条与 ETA；三个动作都先弹确认框（全量 / 清空标 danger），避免误点造成长时间任务或向量丢失。
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import type { UnlistenFn } from "@tauri-apps/api/event";
import ConfirmDialog from "@/components/ConfirmDialog.vue";
import { useConfirm } from "@/components/useConfirm";
import { useToast } from "@/components/useToast";
import type { IndexPanelApi, IndexProgressLike, IndexStatusLike } from "./indexPanel";
import { markPageStale } from "@/utils/crossPageCache";

const props = withDefaults(defineProps<{ api: IndexPanelApi; peerRunning?: boolean }>(), {
  peerRunning: false,
});
const emit = defineEmits<{ (e: "update:running", v: boolean): void }>();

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
/// 是否有索引任务在跑（由后端快照 / 事件同步，不依赖本组件是否一直挂载）
const running = ref(false);
const progress = ref<IndexProgressLike | null>(null);
watch(running, (v) => emit("update:running", v), { immediate: true });

let unlisten: UnlistenFn | null = null;
/// 索引进行中每 5s 刷新一次本地状态（已建立向量数），结束时停掉
let statusTimer: number | undefined = undefined;

function syncStatusTimer() {
  if (running.value && statusTimer === undefined) {
    statusTimer = window.setInterval(() => void loadStatus(), 5000);
  } else if (!running.value && statusTimer !== undefined) {
    window.clearInterval(statusTimer);
    statusTimer = undefined;
  }
}

async function loadStatus() {
  try {
    status.value = await props.api.status();
  } catch (e) {
    showToast(String(e), "error");
  }
}

/// 取后端进度快照（重进页面时恢复进度条与 ETA）
async function refreshProgress() {
  try {
    const p = await props.api.progress();
    progress.value = p;
    running.value = p.running;
  } catch {
    // 快照查询失败不影响使用：后续事件仍会推进进度
  } finally {
    syncStatusTimer();
  }
}

onMounted(async () => {
  await loadStatus();
  await refreshProgress();
  unlisten = await props.api.listen((p) => {
    progress.value = p;
    running.value = p.running;
    syncStatusTimer();
    if (!p.running) void loadStatus();
  });
});
onUnmounted(() => {
  unlisten?.();
  unlisten = null;
  if (statusTimer !== undefined) {
    window.clearInterval(statusTimer);
    statusTimer = undefined;
  }
});

const percent = computed(() => {
  const p = progress.value;
  return p && p.total > 0 ? Math.round((p.current / p.total) * 100) : 0;
});

/// 预估剩余时间文案（无样本时返回空串）
function formatEta(ms: number): string {
  if (!ms || ms <= 0) return "";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `约 ${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `约 ${minutes} 分 ${seconds % 60} 秒`;
  return `约 ${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`;
}
const etaText = computed(() => formatEta(progress.value?.eta_ms ?? 0));

/// 上次索引的三态计数：**已建** = 跑过的条目减失败，**未处理** = 总数 - 跑过的条目。
/// 中止时 `current < total`，必须先算「已建」—— 旧口径拿「total - failed」当成功数，
/// 会把没跑到的整批（含开跑前预检中止的全部条目）显示成「成功」。
const lastRun = computed(() => {
  const p = progress.value;
  if (!p || p.total <= 0) return null;
  return {
    total: p.total,
    indexed: p.current - p.failed,
    failed: p.failed,
    pending: p.total - p.current,
    // 中止原因（正常跑完为空串）；并进本对象，模板里就不必再单独窄化 progress
    reason: p.reason,
  };
});

/// 固定反馈槽是否显示边框 / 底色；无反馈时保留高度但不画空白框
const hasFeedback = computed(() => running.value || multiDim.value || lastRun.value !== null);

const statusText = computed(() => {
  const s = status.value;
  if (!s) return "读取中…";
  const base = `${s.indexed} / ${s.total} ${props.api.unit}已建立向量`;
  if (s.indexed === 0 || s.dims.length === 0) return base;
  // 单维度：照旧只报维度；多维度：摆出分布（不猜哪个是「当前」维度，由用户决定清哪个）
  if (s.dims.length === 1) return `${base}（维度 ${s.dims[0].dim}）`;
  const dist = s.dims.map((d) => `${d.dim}：${d.count} ${props.api.unit}`).join("，");
  return `${base}（维度 ${dist}）`;
});

/// 库里混有多种维度的向量（疑似换过 embedding 模型）：此时要显式提示并给出按维度清空入口
const multiDim = computed(() => (status.value?.dims.length ?? 0) > 1);

/// 增量索引：先确认（仅统计待处理条数；无待处理时直接提示，不弹框）
function requestIncremental() {
  if (running.value || props.peerRunning) return;
  const s = status.value;
  // 多维度并存时增量会一开跑就因维度不一致而终止（后端防线），这里先拦下。
  // 处置指引（清旧维度 → 增量索引）不在此复述：它由下方提示块给出，与后端 `dim_conflict_reason`
  // 同义但只此一份，避免多处各写一份而漂移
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
    `将为 ${pending} ${props.api.unit}未建立向量的${props.api.label}生成向量（已有向量不受影响）。过程中可离开本页，任务会在后端继续。`,
    { title: "增量索引", confirmText: "开始" },
    () => runIndex("Incremental"),
  );
}

/// 全量重建：会先清空已有向量，属破坏性操作
function requestFullRebuild() {
  if (running.value || props.peerRunning) return;
  const s = status.value;
  ask(
    `将先清空现有 ${s?.indexed ?? 0} 条向量，再为全部 ${s?.total ?? 0} ${props.api.unit}${props.api.label}重新生成；期间相似检索结果不完整。` +
      `换 embedding 模型或改了${props.api.rebuildHint}后需要重建。`,
    { title: "全量重建", confirmText: "重建", danger: true },
    () => runIndex("Full"),
  );
}

/// 清空：删除全部向量（不影响原始数据）
function requestClear() {
  if (running.value || props.peerRunning) return;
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

async function runIndex(mode: "Incremental" | "Full") {
  if (running.value || props.peerRunning) return;
  running.value = true;
  progress.value = {
    running: true,
    current: 0,
    total: 0,
    failed: 0,
    file_name: "",
    eta_ms: 0,
    reason: "",
  };
  syncStatusTimer();
  try {
    const r = await props.api.index(mode);
    // 向量状态变了（全量重建先清空；增量中止也可能已写入部分）→ 主页卡片投影的 has_vec 过期
    if (mode === "Full" || r.indexed > 0) markPageStale(props.api.pageKey);
    // 中止（用户取消 / 维度不一致 / 连续失败）与正常完成分开报：中止是「服务不可用」这类问题的唯一可见信号。
    // 「未处理」= 中止时还没轮到的条目（开跑前预检就中止时 = 全部），不能把它算成「已建」
    if (r.aborted) {
      const pending = r.total - r.indexed - r.failed;
      showToast(
        `索引已中止（${r.reason}）：已建 ${r.indexed} ${props.api.unit}，失败 ${r.failed} ${props.api.unit}` +
          (pending > 0 ? `，未处理 ${pending} ${props.api.unit}` : ""),
        "warning",
      );
    } else {
      showToast(
        `索引完成：成功 ${r.indexed} ${props.api.unit}，失败 ${r.failed} ${props.api.unit}`,
        r.failed > 0 ? "warning" : "success",
      );
    }
  } catch (e) {
    showToast(String(e), "error");
  } finally {
    running.value = false;
    syncStatusTimer();
    await loadStatus();
    await refreshProgress();
  }
}

/// 取消索引：任务在下一个条目边界收尾（在途请求跑完为止），
/// 收尾后会推送 `running = false` 的进度与中止原因，故这里不做本地乐观收尾。
async function requestCancel() {
  try {
    const stillRunning = await props.api.cancel();
    showToast(stillRunning ? "已请求取消，正在收尾…" : "任务已结束", "info");
  } catch (e) {
    showToast(String(e), "error");
  }
}

async function clearIndex() {
  try {
    const n = await props.api.clear();
    progress.value = null;
    // 清空后所有卡片的 has_vec 翻为 false：主页下次激活时重载
    markPageStale(props.api.pageKey);
    showToast(`已清空 ${n} 条向量`, "success");
  } catch (e) {
    showToast(String(e), "error");
  } finally {
    await loadStatus();
  }
}

/// 按维度清空：换模型后只清旧维度再增量，比整表全量重建省得多（属破坏性操作，走 danger 确认）
function requestClearDim(dim: number, count: number) {
  if (running.value || props.peerRunning) return;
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
    progress.value = null;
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
      <!-- aria-label 带上分组名（图像 / 提示词向量索引）：设置页两组按钮文本同名，
           无障碍读屏与 e2e 都需要能区分是哪一组 -->
      <button
        type="button"
        class="rounded border px-3 py-1 text-sm transition-colors border-gray-600 text-gray-200 hover:bg-gray-700 disabled:opacity-50"
        :disabled="running || peerRunning"
        :aria-label="`${api.title}：增量索引`"
        :title="peerRunning ? '另一类索引正在运行，完成或取消后再操作' : '增量索引'"
        @click="requestIncremental"
      >
        增量索引
      </button>
      <button
        type="button"
        class="rounded border px-3 py-1 text-sm transition-colors border-gray-600 text-gray-200 hover:bg-gray-700 disabled:opacity-50"
        :disabled="running || peerRunning"
        :aria-label="`${api.title}：全量重建`"
        :title="peerRunning ? '另一类索引正在运行，完成或取消后再操作' : '全量重建'"
        @click="requestFullRebuild"
      >
        全量重建
      </button>
      <button
        type="button"
        class="rounded border px-3 py-1 text-sm text-gray-200 transition-colors border-gray-600 hover:bg-gray-700 disabled:opacity-50"
        :disabled="running || peerRunning"
        :aria-label="`${api.title}：清空索引`"
        :title="peerRunning ? '另一类索引正在运行，完成或取消后再操作' : '清空索引'"
        @click="requestClear"
      >
        清空
      </button>
    </div>
  </div>

  <!-- 固定反馈槽：进度 / 维度冲突 / 上次摘要共用，切换状态不改变面板高度；
       必须持续可见的原因与清空入口留在这里，解释性文字见右上帮助 -->
  <div
    class="mt-2 h-24 shrink-0 overflow-y-auto rounded border px-3 py-2 text-xs"
    :class="hasFeedback ? 'border-gray-700 bg-gray-900/30' : 'border-transparent bg-transparent'"
  >
    <div v-if="running" class="space-y-1.5">
      <div class="flex items-center gap-2">
        <div class="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-gray-700">
          <div
            class="h-full rounded-full bg-blue-600 transition-all"
            :style="{ width: `${Math.min(100, Math.max(0, percent))}%` }"
          ></div>
        </div>
        <span class="shrink-0 tabular-nums text-gray-300">{{ percent }}%</span>
        <button
          type="button"
          class="shrink-0 rounded border px-2 py-0.5 text-xs text-gray-200 transition-colors border-gray-600 hover:bg-gray-700"
          title="在下一个条目边界停止（在途请求跑完为止）"
          :aria-label="`${api.title}：取消索引`"
          @click="requestCancel"
        >
          取消索引
        </button>
      </div>
      <p class="truncate text-sm text-gray-200">
        {{
          progress && progress.total > 0
            ? `正在建立向量... (${progress.current}/${progress.total}，失败 ${progress.failed})`
            : "准备中..."
        }}
        <span v-if="etaText" class="text-gray-400">· 剩余 {{ etaText }}</span>
      </p>
      <p class="truncate text-xs text-gray-500" :title="progress?.file_name ?? ''">
        {{ progress?.file_name ?? "" }}
      </p>
    </div>

    <div v-else-if="multiDim" class="space-y-1.5">
      <p class="text-amber-400">
        库里存在多种维度的向量，检索只会用到同一维度的向量；请清掉旧维度后点「增量索引」。
      </p>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="d in status?.dims ?? []"
          :key="d.dim"
          type="button"
          class="rounded border px-2 py-0.5 transition-colors border-red-500/60 text-red-400 hover:bg-red-500/10 disabled:opacity-50"
          :disabled="running || peerRunning"
          :aria-label="`${api.title}：清空维度 ${d.dim} 的向量`"
          :title="`清空维度 ${d.dim}`"
          @click="requestClearDim(d.dim, d.count)"
        >
          清空维度 {{ d.dim }}（{{ d.count }} {{ api.unit }}）
        </button>
      </div>
    </div>

    <div v-else-if="lastRun" class="space-y-1">
      <p class="text-sm text-gray-200">
        上次索引：共 {{ lastRun.total }} {{ api.unit }}，已建 {{ lastRun.indexed }}
        {{ api.unit }}，失败 {{ lastRun.failed }} {{ api.unit
        }}<template v-if="lastRun.pending > 0"
          >，未处理 {{ lastRun.pending }} {{ api.unit }}</template
        >
      </p>
      <!-- 中止原因要留在页面上：服务没起是常态（llama.cpp 不常驻），原因不能只出现在一次性 toast 里 -->
      <p v-if="lastRun.reason" class="text-xs text-amber-400">{{ lastRun.reason }}</p>
    </div>
  </div>

  <!-- 索引动作确认（增量 / 全量重建 / 清空；后两者 danger 样式） -->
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
