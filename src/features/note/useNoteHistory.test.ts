import { afterEach, describe, expect, it, vi } from "vitest";
import { useNoteHistory } from "./useNoteHistory";

const snapshot = (content: string) => ({
  title: "笔记",
  content,
  caret: { field: "content" as const, start: 0, end: 0 },
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useNoteHistory", () => {
  it("撤销 / 重做各保留 10 步", () => {
    const history = useNoteHistory(10);
    history.reset(snapshot("0"));
    for (let i = 1; i <= 11; i += 1) history.record(snapshot(String(i)));

    expect(history.undoDepth()).toBe(10);
    for (let i = 0; i < 10; i += 1) expect(history.undo()?.content).toBe(String(10 - i));
    expect(history.undo()).toBeNull();
    expect(history.redoDepth()).toBe(10);
  });

  it("新操作清空未来栈", () => {
    const history = useNoteHistory(10);
    history.reset(snapshot("0"));
    history.record(snapshot("1"));
    history.record(snapshot("2"));
    expect(history.undo()?.content).toBe("1");
    expect(history.canRedo()).toBe(true);

    history.record(snapshot("3"));
    expect(history.canRedo()).toBe(false);
    expect(history.undo()?.content).toBe("1");
  });

  it("连续输入合并为一步，停顿后另起一步", () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const history = useNoteHistory(10);
    history.reset(snapshot(""));
    history.record(snapshot("你"), { coalesceKey: "content" });
    vi.setSystemTime(100);
    history.record(snapshot("你好"), { coalesceKey: "content" });
    expect(history.undoDepth()).toBe(1);
    expect(history.undo()?.content).toBe("");

    vi.setSystemTime(800);
    history.record(snapshot("你好"), { coalesceKey: "content" });
    vi.setSystemTime(1500);
    history.record(snapshot("你好呀"), { coalesceKey: "content" });
    expect(history.undoDepth()).toBe(2);
  });

  it("快照不共享可变引用", () => {
    const history = useNoteHistory(10);
    const initial = snapshot("0");
    history.reset(initial);
    const next = snapshot("1");
    history.record(next);
    next.caret.start = 99;
    expect(history.undo()?.caret.start).toBe(0);
  });
});
