/**
 * 索引面板的「类别差异」契约：图像与提示词共用同一个面板组件 `SimilarityIndexPanel.vue`，
 * 由设置页按类别注入命令、事件与文案。放在独立模块而非 SFC 内，便于两边共同引用类型。
 *
 * 这里的 `*Like` 类型与后端结构体同形（`bindings.ts` 里的 `SimilarityStatus`、
 * `SimilarityIndexProgress` / `PromptIndexProgress`、`SimilarityIndexSummary` 可直接传入）。
 */
import type { UnlistenFn } from "@tauri-apps/api/event";
import type { PageKey } from "@/utils/crossPageCache";

/** 进度载荷：图像 / 提示词两个事件结构同形（提示词侧的 `file_name` 是标题）。 */
export interface IndexProgressLike {
  running: boolean;
  current: number;
  total: number;
  failed: number;
  file_name: string;
  eta_ms: number;
  /** 是否暂停：任务仍在跑，但在条目边界等待恢复 */
  paused: boolean;
  /** 中止原因（用户取消 / 连续失败）；正常跑完为空串 */
  reason: string;
}

/** 索引结果统计（与后端 `SimilarityIndexSummary` 同形）。 */
export interface IndexSummaryLike {
  total: number;
  /** 实际处理的条数：中止时小于 total */
  indexed: number;
  failed: number;
  aborted: boolean;
  /** 中止原因；正常跑完为空串 */
  reason: string;
}

/** 单一维度下的向量条数（与后端 `DimCount` 同形）。 */
export interface DimCountLike {
  dim: number;
  count: number;
}

/** 索引状态（与后端 `SimilarityStatus` 同形）。 */
export interface IndexStatusLike {
  total: number;
  indexed: number;
  /** 已建立向量的维度分布（按条数降序、同数按维度升序）；空数组 = 尚未建立任何向量 */
  dims: DimCountLike[];
}

/** 父组件注入的「类别差异」：命令、事件与文案。 */
export type IndexTaskKind = "image" | "prompt";

export interface IndexPanelApi {
  /** 索引域：图像 / 提示词，供全局任务弹窗区分标题 */
  kind: IndexTaskKind;
  /** 小节标题，如「图像向量索引」 */
  title: string;
  /** 句子里用的类别名，如「图像」/「提示词」 */
  label: string;
  /** 量词，如「张」/「条」 */
  unit: string;
  /** 状态栏下方的口径说明 */
  hint: string;
  /** 需要全量重建的原因，如「预处理规则」/「内容口径」 */
  rebuildHint: string;
  /** 清空向量的影响说明 */
  clearHint: string;
  /** 变更向量后需要标脏的主页（卡片投影带 has_vec，索引/清空后下次激活时重载） */
  pageKey: PageKey;
  status: () => Promise<IndexStatusLike>;
  progress: () => Promise<IndexProgressLike>;
  listen: (cb: (p: IndexProgressLike) => void) => Promise<UnlistenFn>;
  index: (mode: "Incremental" | "Full") => Promise<IndexSummaryLike>;
  /** 请求取消正在跑的索引（下一个条目边界生效）；返回是否确实有任务在跑 */
  cancel: () => Promise<boolean>;
  /** 暂停 / 恢复（下一个条目边界生效）；返回是否确实有任务在跑 */
  pause: () => Promise<boolean>;
  resume: () => Promise<boolean>;
  clear: () => Promise<number>;
  /** 只清空指定维度的向量（换模型后清掉旧维度再增量，避免整表全量重建）；返回清除条数 */
  clearDim: (dim: number) => Promise<number>;
}
