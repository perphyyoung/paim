import { describe, expect, it } from "vitest";
import {
  buildScrollSyncPoints,
  mapPreviewToSource,
  mapSourceToPreview,
  type ScrollSyncPair,
} from "./noteScrollSync";

describe("分栏滚动同步映射", () => {
  const block: ScrollSyncPair = { srcTop: 16, srcBottom: 42, previewTop: 16, previewBottom: 60 };

  it("单块内线性插值，两端对齐滚动上限", () => {
    const points = buildScrollSyncPoints([block], 200, 300);
    expect(points).toEqual([
      { src: 0, preview: 0 },
      { src: 16, preview: 16 },
      { src: 42, preview: 60 },
      { src: 200, preview: 300 },
    ]);
    expect(mapSourceToPreview(points, 29)).toBe(38);
    expect(mapSourceToPreview(points, -5)).toBe(0);
    expect(mapSourceToPreview(points, 999)).toBe(300);
  });

  it("预览 → 源码是同一折线的反向", () => {
    const points = buildScrollSyncPoints([block], 200, 300);
    expect(mapPreviewToSource(points, 38)).toBe(29);
    expect(mapPreviewToSource(points, 60)).toBe(42);
    expect(mapPreviewToSource(points, 1000)).toBe(200);
  });

  it("块间空隙（空行 / 边距）线性过渡", () => {
    const points = buildScrollSyncPoints(
      [block, { srcTop: 80, srcBottom: 106, previewTop: 120, previewBottom: 180 }],
      200,
      300,
    );
    expect(mapSourceToPreview(points, 61)).toBe(90);
    expect(mapPreviewToSource(points, 90)).toBe(61);
  });

  it("空锚点只有端点时按端点映射，空点返回 0", () => {
    const points = buildScrollSyncPoints([], 100, 200);
    expect(mapSourceToPreview(points, 50)).toBe(100);
    expect(mapPreviewToSource(points, 50)).toBe(25);
    expect(mapSourceToPreview([], 10)).toBe(0);
    expect(mapPreviewToSource([], 10)).toBe(0);
  });

  it("重叠 / 逆序锚点被规范化为单调折线", () => {
    const points = buildScrollSyncPoints(
      [
        { srcTop: 10, srcBottom: 20, previewTop: 100, previewBottom: 120 },
        { srcTop: 50, srcBottom: 60, previewTop: 40, previewBottom: 50 },
      ],
      100,
      200,
    );
    for (let i = 1; i < points.length; i++) {
      expect(points[i].src).toBeGreaterThanOrEqual(points[i - 1].src);
      expect(points[i].preview).toBeGreaterThanOrEqual(points[i - 1].preview);
    }
  });

  it("同一 src 重复点取最大 preview，映射不回落", () => {
    const points = buildScrollSyncPoints(
      [{ srcTop: 20, srcBottom: 40, previewTop: 10, previewBottom: 50 }],
      100,
      100,
    );
    const ys = [0, 5, 10, 20, 30, 40, 60, 100].map((y) => mapSourceToPreview(points, y));
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThanOrEqual(ys[i - 1]);
  });
});
