import { describe, expect, it } from "vitest";
import {
  caretLine,
  caretOffset,
  deleteLine,
  deleteLines,
  moveLines,
  selectionLines,
} from "./noteLineOps";

describe("caretLine / caretOffset", () => {
  it("offset 与 (行, 列) 互转，越界钳制", () => {
    const text = "abc\ndef";
    expect(caretLine(text, 0)).toEqual({ index: 0, column: 0 });
    expect(caretLine(text, 5)).toEqual({ index: 1, column: 1 });
    expect(caretLine(text, 999)).toEqual({ index: 1, column: 3 });
    expect(caretOffset(text, 1, 2)).toBe(6);
    expect(caretOffset(text, 99, 99)).toBe(7);
  });
});

describe("selectionLines", () => {
  it("只有光标返回 null", () => {
    expect(selectionLines("a\nb\nc", 1, 1)).toBeNull();
  });
  it("终点落在行首时那行不算选中", () => {
    expect(selectionLines("a\nb\nc", 0, 4)).toEqual({ first: 0, last: 1 });
  });
  it("选区落在行内时含该行", () => {
    expect(selectionLines("a\nb\nc", 2, 3)).toEqual({ first: 1, last: 1 });
  });
});

describe("deleteLines", () => {
  it("删中间行吃块尾换行，光标落块首", () => {
    expect(deleteLines("a\nb\nc", 1, 1)).toEqual({ start: 2, end: 4, caret: 2 });
  });
  it("删末行吃块首换行，光标收上一行行尾", () => {
    expect(deleteLine("a\nb", 1)).toEqual({ start: 1, end: 3, caret: 1 });
  });
  it("删含末尾空行", () => {
    expect(deleteLine("a\n", 1)).toEqual({ start: 1, end: 2, caret: 1 });
  });
  it("整篇删除清空", () => {
    expect(deleteLines("a\nb", 0, 1)).toEqual({ start: 0, end: 3, caret: 0 });
  });
});

describe("moveLines", () => {
  const list = ["A", "B", "C", "D"];
  it("整体上移 / 下移与相邻行交换", () => {
    expect(moveLines(list, 1, 2, -1)).toEqual(["B", "C", "A", "D"]);
    expect(moveLines(list, 1, 2, 1)).toEqual(["A", "D", "B", "C"]);
  });
  it("顶到首 / 底返回 null", () => {
    expect(moveLines(list, 0, 0, -1)).toBeNull();
    expect(moveLines(list, 3, 3, 1)).toBeNull();
  });
  it("整篇一块两方向都动不了", () => {
    expect(moveLines(list, 0, 3, -1)).toBeNull();
  });
  it("空列表返回 null，不改入参", () => {
    expect(moveLines([], 0, 0, 1)).toBeNull();
    expect(list).toEqual(["A", "B", "C", "D"]);
  });
});
