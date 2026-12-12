/**
 * 全局索引任务控制器：模块级单例，设置面板关闭后仍持有进度事件与任务状态。
 * 面板只负责发起与确认；进度、暂停 / 恢复、取消、最小化统一由这里管理。
 */
import { computed, ref } from "vue";
import type { UnlistenFn } from "@tauri-apps/api/event";
import type { IndexPanelApi, IndexProgressLike, IndexSummaryLike } from "./indexPanel";
import { imageApi, promptApi } from "./indexApis";
import { useToast } from "@/components/useToast";
import { markPageStale } from "@/utils/crossPageCache";

const { showToast } = useToast();

type Phase = "idle" | "progress" | "done" | "error";

const phase = ref<Phase>("idle");
const apiRef = ref<IndexPanelApi | null>(null);
const progress = ref<IndexProgressLike | null>(null);
const summary = ref<IndexSummaryLike | null>(null);
const error = ref("");
const minimized = ref(false);
/// 面板据此在任务结束后重拉本表的已建向量数
const revision = ref(0);

let unlisten: UnlistenFn | null = null;

const running = computed(() => phase.value === "progress");
const paused = computed(() => !!progress.value?.paused);
const title = computed(() => apiRef.value?.title ?? "索引任务");
const label = computed(() => apiRef.value?.label ?? "条目");
const unit = computed(() => apiRef.value?.unit ?? "条");
const percent = computed(() => {
  const p = progress.value;
  return p && p.total > 0 ? Math.min(100, Math.round((p.current / p.total) * 100)) : 0;
});
const visible = computed(() => phase.value !== "idle" && (running.value || !minimized.value));

function formatEta(ms: number): string {
  if (!ms || ms <= 0) return "";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `约 ${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `约 ${minutes} 分 ${seconds % 60} 秒`;
  return `约 ${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`;
}
const etaText = computed(() => formatEta(progress.value?.eta_ms ?? 0));

function detailText(): string {
  const p = progress.value;
  if (!p) return "准备中…";
  if (p.total > 0) {
    return `${p.current} / ${p.total} ${unit.value}，失败 ${p.failed}${etaText.value ? ` · 剩余 ${etaText.value}` : ""}`;
  }
  return "准备中…";
}

async function start(api: IndexPanelApi, mode: "Incremental" | "Full") {
  if (running.value) return;
  unlisten?.();
  apiRef.value = api;
  phase.value = "progress";
  progress.value = null;
  summary.value = null;
  error.value = "";
  minimized.value = false;
  unlisten = await api.listen((p) => {
    progress.value = p;
  });
  try {
    const result = await api.index(mode);
    summary.value = result;
    phase.value = "done";
    if (mode === "Full" || result.indexed > 0) markPageStale(api.pageKey);
    revision.value += 1;
    if (result.aborted) {
      showToast(`索引已中止：${result.reason}`, "warning");
    } else {
      showToast(
        `索引完成：成功 ${result.indexed} ${unit.value}，失败 ${result.failed} ${unit.value}`,
        "success",
      );
    }
  } catch (e) {
    error.value = String(e);
    phase.value = "error";
    showToast(String(e), "error");
  } finally {
    unlisten?.();
    unlisten = null;
  }
}

async function pause() {
  if (!running.value || paused.value) return;
  await apiRef.value?.pause();
}

async function resume() {
  if (!running.value || !paused.value) return;
  await apiRef.value?.resume();
}

async function cancel() {
  if (!running.value) return;
  await apiRef.value?.cancel();
}

/// 运行中关闭视作最小化，避免误关任务；结束后才真正清空
function close() {
  if (running.value) {
    minimized.value = true;
    return;
  }
  phase.value = "idle";
  apiRef.value = null;
  progress.value = null;
  summary.value = null;
  error.value = "";
  minimized.value = false;
}

async function restore() {
  if (running.value) return;
  for (const api of [imageApi, promptApi]) {
    try {
      const p = await api.progress();
      if (!p.running) continue;
      apiRef.value = api;
      phase.value = "progress";
      progress.value = p;
      minimized.value = false;
      unlisten?.();
      unlisten = await api.listen((next) => {
        progress.value = next;
      });
      return;
    } catch {
      // 查询失败不影响当前会话：任务事件仍会推进
    }
  }
}

export function useIndexTask() {
  return {
    phase,
    running,
    paused,
    title,
    label,
    unit,
    progress,
    summary,
    error,
    minimized,
    visible,
    percent,
    detailText,
    revision,
    start,
    pause,
    resume,
    cancel,
    close,
    minimize: () => {
      minimized.value = true;
    },
    expand: () => {
      minimized.value = false;
    },
    restore,
  };
}
