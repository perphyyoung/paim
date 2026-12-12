// 卡片悬停原图预览的状态机单测（`pnpm test:ui`，node 环境）。
//
// 测什么：延迟到点才请求、移出/换锚点取消、后停留者覆盖前者、命中路径缓存不请求、失败态、开关。
// 定位数学由 `imagePreviewPosition.test.ts` 单独覆盖；e2e/33 验证真实渲染主线。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ peekImageSrc: vi.fn(), resolveImageSrc: vi.fn() }));

vi.mock("@/utils/imageSrcCache", () => ({
  peekImageSrc: mocks.peekImageSrc,
  resolveImageSrc: mocks.resolveImageSrc,
}));

import {
  CARD_HOVER_PREVIEW_DELAY_LIMITS,
  CARD_HOVER_PREVIEW_DELAY_MS,
  cardHoverPreviewDelayMs,
  cardHoverPreviewEnabled,
  cardHoverPreviewFailed,
  cardHoverPreviewLoading,
  cardHoverPreviewUrl,
  cardHoverPreviewVisible,
  closeCardHoverPreview,
  scheduleCardHoverPreview,
  setCardHoverPreviewDelay,
  setCardHoverPreviewEnabled,
} from "./cardHoverPreview";

/// 卡片节点替身：只提供状态机用到的两个成员（node 环境无 DOM）
function fakeCard(rect = { left: 600, right: 800, top: 100, bottom: 300 }): HTMLElement {
  return {
    isConnected: true,
    getBoundingClientRect: () => ({
      ...rect,
      x: rect.left,
      y: rect.top,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top,
      toJSON: () => ({}),
    }),
  } as unknown as HTMLElement;
}

function stubWindow(innerWidth = 1200, innerHeight = 800): void {
  vi.stubGlobal("window", { innerWidth, innerHeight });
}

/// localStorage 替身：node 环境没有 WebView 的存储，setter 写入靠它断言
let storage = new Map<string, string>();
function stubLocalStorage(): void {
  storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mocks.peekImageSrc.mockReturnValue(null);
  stubWindow();
  stubLocalStorage();
  // 每个用例从默认配置开始（模块级 ref 会被前一个用例改过）
  setCardHoverPreviewDelay(CARD_HOVER_PREVIEW_DELAY_MS);
  setCardHoverPreviewEnabled(true);
  closeCardHoverPreview();
});

afterEach(() => {
  closeCardHoverPreview();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("cardHoverPreview 延迟与取消", () => {
  it("满 1s 才请求并显示原图（到点前不发 IPC）", async () => {
    mocks.resolveImageSrc.mockResolvedValue("asset://C:/data/images/a.png");
    scheduleCardHoverPreview({ id: "i-delay", el: fakeCard() });

    await vi.advanceTimersByTimeAsync(CARD_HOVER_PREVIEW_DELAY_MS - 1);
    expect(cardHoverPreviewVisible.value).toBe(false);
    expect(mocks.resolveImageSrc).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(cardHoverPreviewVisible.value).toBe(true);
    expect(mocks.resolveImageSrc).toHaveBeenCalledWith("i-delay");
    expect(cardHoverPreviewUrl.value).toBe("asset://C:/data/images/a.png");
    expect(cardHoverPreviewLoading.value).toBe(false);
    expect(cardHoverPreviewFailed.value).toBe(false);
  });

  it("延迟内移出：到点也不显示、不发请求", async () => {
    scheduleCardHoverPreview({ id: "i-leave", el: fakeCard() });
    await vi.advanceTimersByTimeAsync(300);
    closeCardHoverPreview();

    await vi.advanceTimersByTimeAsync(CARD_HOVER_PREVIEW_DELAY_MS * 2);
    expect(cardHoverPreviewVisible.value).toBe(false);
    expect(mocks.resolveImageSrc).not.toHaveBeenCalled();
  });

  it("后停留者覆盖前者：先扫过的卡不会弹", async () => {
    mocks.resolveImageSrc.mockImplementation(async (id: string) => `asset://C:/data/${id}.png`);
    scheduleCardHoverPreview({ id: "i-first", el: fakeCard() });
    await vi.advanceTimersByTimeAsync(600);

    // 换到第二张卡（第一张的计时器应被取消，而不是两个都到点）
    scheduleCardHoverPreview({ id: "i-second", el: fakeCard() });
    await vi.advanceTimersByTimeAsync(600);
    expect(cardHoverPreviewVisible.value).toBe(false);

    await vi.advanceTimersByTimeAsync(400);
    expect(cardHoverPreviewVisible.value).toBe(true);
    expect(mocks.resolveImageSrc).toHaveBeenCalledTimes(1);
    expect(mocks.resolveImageSrc).toHaveBeenCalledWith("i-second");
  });

  it("原图加载失败显示失败态（不留空白浮层）", async () => {
    mocks.resolveImageSrc.mockRejectedValue(new Error("原图被移走"));
    scheduleCardHoverPreview({ id: "i-fail", el: fakeCard() });
    await vi.advanceTimersByTimeAsync(CARD_HOVER_PREVIEW_DELAY_MS);

    expect(cardHoverPreviewVisible.value).toBe(true);
    expect(cardHoverPreviewFailed.value).toBe(true);
    expect(cardHoverPreviewLoading.value).toBe(false);
    expect(cardHoverPreviewUrl.value).toBe("");
  });

  it("同一张卡二次悬停走路径缓存，不再请求", async () => {
    mocks.resolveImageSrc.mockResolvedValue("asset://C:/data/images/cached.png");
    const el = fakeCard();
    scheduleCardHoverPreview({ id: "i-cache", el });
    await vi.advanceTimersByTimeAsync(CARD_HOVER_PREVIEW_DELAY_MS);
    closeCardHoverPreview();

    // 二次悬停命中共享路径缓存（真实实现由 imageSrcCache 提供）
    mocks.peekImageSrc.mockReturnValue("asset://C:/data/images/cached.png");
    scheduleCardHoverPreview({ id: "i-cache", el });
    await vi.advanceTimersByTimeAsync(CARD_HOVER_PREVIEW_DELAY_MS);
    expect(cardHoverPreviewVisible.value).toBe(true);
    expect(cardHoverPreviewUrl.value).toBe("asset://C:/data/images/cached.png");
    expect(mocks.resolveImageSrc).toHaveBeenCalledTimes(1);
  });

  it("锚点已从 DOM 移除（虚拟滚动复用）时到点不打开", async () => {
    const el = fakeCard();
    (el as unknown as { isConnected: boolean }).isConnected = false;
    scheduleCardHoverPreview({ id: "i-detached", el });
    await vi.advanceTimersByTimeAsync(CARD_HOVER_PREVIEW_DELAY_MS);

    expect(cardHoverPreviewVisible.value).toBe(false);
    expect(mocks.resolveImageSrc).not.toHaveBeenCalled();
  });
});

describe("cardHoverPreview 配置", () => {
  it("默认延迟 1s、默认开启", () => {
    expect(cardHoverPreviewDelayMs.value).toBe(CARD_HOVER_PREVIEW_DELAY_MS);
    expect(cardHoverPreviewEnabled.value).toBe(true);
  });

  it("改延迟后写入偏好，并按新值排期", async () => {
    setCardHoverPreviewDelay(2_500);
    expect(cardHoverPreviewDelayMs.value).toBe(2_500);
    expect(storage.get("cardHoverPreviewDelay")).toBe("2500");

    mocks.resolveImageSrc.mockResolvedValue("asset://C:/data/cfg.png");
    scheduleCardHoverPreview({ id: "i-cfg", el: fakeCard() });
    await vi.advanceTimersByTimeAsync(2_499);
    expect(cardHoverPreviewVisible.value).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(cardHoverPreviewVisible.value).toBe(true);
  });

  it("越界/非法延迟收敛到合法范围", () => {
    setCardHoverPreviewDelay(CARD_HOVER_PREVIEW_DELAY_LIMITS.min - 100);
    expect(cardHoverPreviewDelayMs.value).toBe(CARD_HOVER_PREVIEW_DELAY_LIMITS.min);
    setCardHoverPreviewDelay(CARD_HOVER_PREVIEW_DELAY_LIMITS.max + 100);
    expect(cardHoverPreviewDelayMs.value).toBe(CARD_HOVER_PREVIEW_DELAY_LIMITS.max);
    setCardHoverPreviewDelay(Number.NaN);
    expect(cardHoverPreviewDelayMs.value).toBe(CARD_HOVER_PREVIEW_DELAY_MS);
  });

  it("关闭开关后不再排期，重新开启恢复", async () => {
    setCardHoverPreviewEnabled(false);
    expect(storage.get("cardHoverPreviewEnabled")).toBe("0");
    scheduleCardHoverPreview({ id: "i-off", el: fakeCard() });
    await vi.advanceTimersByTimeAsync(CARD_HOVER_PREVIEW_DELAY_MS * 2);
    expect(cardHoverPreviewVisible.value).toBe(false);
    expect(mocks.resolveImageSrc).not.toHaveBeenCalled();

    setCardHoverPreviewEnabled(true);
    mocks.resolveImageSrc.mockResolvedValue("asset://C:/data/on.png");
    scheduleCardHoverPreview({ id: "i-on", el: fakeCard() });
    await vi.advanceTimersByTimeAsync(CARD_HOVER_PREVIEW_DELAY_MS);
    expect(cardHoverPreviewVisible.value).toBe(true);
  });

  it("修改配置会收起已显示的浮层", async () => {
    mocks.resolveImageSrc.mockResolvedValue("asset://C:/data/close.png");
    scheduleCardHoverPreview({ id: "i-close", el: fakeCard() });
    await vi.advanceTimersByTimeAsync(CARD_HOVER_PREVIEW_DELAY_MS);
    expect(cardHoverPreviewVisible.value).toBe(true);

    setCardHoverPreviewDelay(1_500);
    expect(cardHoverPreviewVisible.value).toBe(false);
  });

  it("旧偏好键只读兼容，新键写入", async () => {
    storage.delete("cardHoverPreviewDelay");
    storage.delete("cardHoverPreviewEnabled");
    storage.set("homeCardHoverPreviewDelay", "1500");
    storage.set("homeCardHoverPreviewEnabled", "0");
    vi.resetModules();
    const fresh = await import("./cardHoverPreview");

    expect(fresh.cardHoverPreviewDelayMs.value).toBe(1_500);
    expect(fresh.cardHoverPreviewEnabled.value).toBe(false);
    fresh.setCardHoverPreviewDelay(2_000);
    fresh.setCardHoverPreviewEnabled(true);
    expect(storage.get("cardHoverPreviewDelay")).toBe("2000");
    expect(storage.get("cardHoverPreviewEnabled")).toBe("1");
    expect(storage.get("homeCardHoverPreviewDelay")).toBe("1500");
  });
});
