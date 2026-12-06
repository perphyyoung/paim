import { describe, expect, it } from "vitest";
import { isTextEditingTarget } from "./focus";

function target(value: Record<string, unknown>): EventTarget {
  return value as unknown as EventTarget;
}

describe("isTextEditingTarget", () => {
  it("识别文本编辑控件", () => {
    expect(isTextEditingTarget(target({ tagName: "TEXTAREA" }))).toBe(true);
    expect(isTextEditingTarget(target({ tagName: "SELECT" }))).toBe(true);
    expect(isTextEditingTarget(target({ tagName: "INPUT", type: "text" }))).toBe(true);
    expect(isTextEditingTarget(target({ tagName: "INPUT", type: "search" }))).toBe(true);
    expect(isTextEditingTarget(target({ tagName: "INPUT", type: "date" }))).toBe(true);
    expect(isTextEditingTarget(target({ tagName: "DIV", isContentEditable: true }))).toBe(true);
    expect(
      isTextEditingTarget(
        target({
          tagName: "DIV",
          getAttribute: (name: string) => (name === "role" ? "textbox" : null),
        }),
      ),
    ).toBe(true);
  });

  it("放行普通交互控件与静态节点", () => {
    expect(isTextEditingTarget(target({ tagName: "INPUT", type: "checkbox" }))).toBe(false);
    expect(isTextEditingTarget(target({ tagName: "BUTTON" }))).toBe(false);
    expect(isTextEditingTarget(target({ tagName: "DIV" }))).toBe(false);
    expect(isTextEditingTarget(null)).toBe(false);
  });
});
