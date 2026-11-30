import { afterEach, describe, expect, it, vi } from "vitest";
import { hasBlockingOverlay, isTextEditingTarget, shortcutOverlayGuard } from "@/utils/overlay";

const visibleRect = [{}] as unknown as DOMRectList;

function overlay(visible = true) {
  return {
    getClientRects: () => (visible ? visibleRect : ([] as unknown as DOMRectList)),
  } as unknown as HTMLElement;
}

function keyA(target: EventTarget | null, preventDefault = vi.fn()): KeyboardEvent {
  return {
    code: "KeyA",
    target,
    preventDefault,
  } as unknown as KeyboardEvent;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("blocking overlay guard", () => {
  it("没有 DOM 或没有浮层时放行", () => {
    expect(hasBlockingOverlay()).toBe(false);
    vi.stubGlobal("document", { querySelectorAll: () => [] });
    expect(hasBlockingOverlay()).toBe(false);
  });

  it("可见 dialog / menu / 标记浮层会阻塞页面快捷键", () => {
    vi.stubGlobal("document", { querySelectorAll: () => [overlay()] });
    vi.stubGlobal("getComputedStyle", () => ({ display: "block", visibility: "visible" }));
    expect(hasBlockingOverlay()).toBe(true);
  });

  it("隐藏浮层不阻塞", () => {
    vi.stubGlobal("document", { querySelectorAll: () => [overlay(false)] });
    expect(hasBlockingOverlay()).toBe(false);
  });

  it("浮层内文本输入框保留原生 Ctrl+A，其他位置阻止穿透", () => {
    vi.stubGlobal("document", { querySelectorAll: () => [overlay()] });
    vi.stubGlobal("getComputedStyle", () => ({ display: "block", visibility: "visible" }));

    const preventInput = vi.fn();
    expect(
      shortcutOverlayGuard(
        keyA({ tagName: "INPUT", type: "text" } as unknown as EventTarget, preventInput),
      ),
    ).toBe("native");
    expect(preventInput).not.toHaveBeenCalled();

    const preventBody = vi.fn();
    expect(
      shortcutOverlayGuard(keyA({ tagName: "DIV" } as unknown as EventTarget, preventBody)),
    ).toBe("stop");
    expect(preventBody).toHaveBeenCalledOnce();
  });

  it("识别文本编辑控件但放行复选框", () => {
    expect(isTextEditingTarget({ tagName: "TEXTAREA" } as unknown as EventTarget)).toBe(true);
    expect(
      isTextEditingTarget({ tagName: "INPUT", type: "search" } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isTextEditingTarget({ tagName: "INPUT", type: "checkbox" } as unknown as EventTarget),
    ).toBe(false);
    expect(
      isTextEditingTarget({
        tagName: "DIV",
        isContentEditable: true,
      } as unknown as EventTarget),
    ).toBe(true);
  });
});
