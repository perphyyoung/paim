/**
 * 笔记分栏双向滚动同步的纯映射：以渲染块（源码侧像素区间 ↔ 预览侧像素区间）为锚点，
 * 构建单调分段线性折线，源码内容坐标 ↔ 预览内容坐标互查。
 * DOM 采集留在 NotePage，本模块只做数学、可单测。
 */

export interface ScrollSyncPair {
  srcTop: number;
  srcBottom: number;
  previewTop: number;
  previewBottom: number;
}

export interface ScrollSyncPoint {
  src: number;
  preview: number;
}

/**
 * 把块级锚点对转成按 src（预览侧按 preview）都单调不减的控制点；
 * 首尾补 (0, 0) 与 (srcScrollMax, previewScrollMax)，滚到顶 / 底时两侧对齐。
 */
export function buildScrollSyncPoints(
  pairs: readonly ScrollSyncPair[],
  srcScrollMax: number,
  previewScrollMax: number,
): ScrollSyncPoint[] {
  const raw: ScrollSyncPoint[] = [];
  for (const pair of pairs) {
    if (
      ![pair.srcTop, pair.srcBottom, pair.previewTop, pair.previewBottom].every(Number.isFinite)
    ) {
      continue;
    }
    const srcTop = Math.max(0, pair.srcTop);
    const srcBottom = Math.max(srcTop, pair.srcBottom);
    const previewTop = Math.max(0, pair.previewTop);
    const previewBottom = Math.max(previewTop, pair.previewBottom);
    raw.push({ src: srcTop, preview: previewTop });
    raw.push({ src: srcBottom, preview: previewBottom });
  }
  if (raw.length === 0 && srcScrollMax <= 0) return [];
  raw.push({ src: 0, preview: 0 });
  raw.push({ src: Math.max(0, srcScrollMax), preview: Math.max(0, previewScrollMax) });
  raw.sort((a, b) => a.src - b.src || a.preview - b.preview);

  const points: ScrollSyncPoint[] = [];
  let maxPreview = 0;
  for (const point of raw) {
    const preview = Math.max(maxPreview, point.preview);
    maxPreview = preview;
    const last = points[points.length - 1];
    if (last && last.src === point.src) {
      last.preview = preview;
      continue;
    }
    points.push({ src: point.src, preview });
  }
  return points;
}

function mapAxis(
  points: readonly ScrollSyncPoint[],
  value: number,
  key: "src" | "preview",
  out: "src" | "preview",
): number {
  if (points.length === 0) return 0;
  const first = points[0];
  const last = points[points.length - 1];
  if (value <= first[key]) return first[out];
  if (value >= last[key]) return last[out];
  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid][key] <= value) lo = mid;
    else hi = mid;
  }
  const a = points[lo];
  const b = points[hi];
  const span = b[key] - a[key];
  if (span <= 0) return b[out];
  return a[out] + ((value - a[key]) / span) * (b[out] - a[out]);
}

/** 源码内容坐标 → 预览内容坐标（分段线性，超界钳到端点）。 */
export function mapSourceToPreview(points: readonly ScrollSyncPoint[], srcY: number): number {
  return mapAxis(points, srcY, "src", "preview");
}

/** 预览内容坐标 → 源码内容坐标（同一折线反向，超界钳到端点）。 */
export function mapPreviewToSource(points: readonly ScrollSyncPoint[], previewY: number): number {
  return mapAxis(points, previewY, "preview", "src");
}

export interface SourceLineSpan {
  startLine: number;
  endLine: number;
}

/**
 * 源码行 → 预览叶子块下标：优先命中包含该行的块；
 * 空行 / 块外时取下一块（尾后取上一块）；无块返回 -1。
 * 传入的块需按源码顺序排列。
 */
export function findPreviewBlockForLine(blocks: readonly SourceLineSpan[], line: number): number {
  if (blocks.length === 0) return -1;
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (line >= block.startLine && line <= block.endLine) return i;
    if (line < block.startLine) return i;
  }
  return blocks.length - 1;
}

/** 预览块内点击位置（clientY）→ 1-based 源码行号：按块内纵向比例映射，单行块直接返回起始行。 */
export function lineFromBlockClick(
  startLine: number,
  endLine: number,
  top: number,
  height: number,
  clientY: number,
): number {
  const first = Math.min(startLine, endLine);
  const last = Math.max(startLine, endLine);
  if (last <= first || !Number.isFinite(height) || height <= 0 || !Number.isFinite(clientY)) {
    return first;
  }
  const count = last - first + 1;
  const ratio = Math.min(1, Math.max(0, (clientY - top) / height));
  const offset = Math.min(count - 1, Math.floor(ratio * count));
  return first + offset;
}
