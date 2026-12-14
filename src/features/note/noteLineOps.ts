/**
 * 笔记源码的行级编辑纯计算（从 dnote `features/notes/logic.ts` 移植）：
 * 光标 / 选区 → 逻辑行 → 文本区间与光标偏移，交给组件落到 textarea。
 * 不碰 DOM、不发命令，全部可单测。行按 `\n` 切分，列按字符数。
 */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 光标 offset → 所在行的行号与行内列 */
export function caretLine(text: string, offset: number): { index: number; column: number } {
  const at = clamp(offset, 0, text.length);
  const before = text.slice(0, at);
  return { index: before.split("\n").length - 1, column: at - (before.lastIndexOf("\n") + 1) };
}

/** (行号, 行内列) → offset；行号与列都钳制到合法范围 */
export function caretOffset(text: string, index: number, column: number): number {
  const lines = text.split("\n");
  const i = clamp(index, 0, lines.length - 1);
  let offset = 0;
  for (let k = 0; k < i; k += 1) offset += lines[k].length + 1;
  return offset + clamp(column, 0, lines[i].length);
}

/**
 * 选区覆盖的行范围（含首尾）；只有光标（无选区）返回 null。
 * 终点正好落在某行行首时那行未被选中（浏览器选区是 [from, to)）。
 */
export function selectionLines(
  text: string,
  start: number,
  end: number,
): { first: number; last: number } | null {
  if (start === end) return null;
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  const first = caretLine(text, from).index;
  const head = caretLine(text, to);
  const last = head.column === 0 ? Math.max(first, head.index - 1) : head.index;
  return { first, last };
}

/**
 * 删掉 [first, last] 逻辑行：块后有行就吃块尾行尾的 \n，光标落块首；
 * 块含末行时吃块首行首的 \n，光标收上一行行尾；整篇在块里则清空。
 */
export function deleteLines(
  text: string,
  first: number,
  last: number,
): { start: number; end: number; caret: number } {
  const lines = text.split("\n");
  const f = clamp(Math.min(first, last), 0, lines.length - 1);
  const l = clamp(Math.max(first, last), f, lines.length - 1);
  const start = caretOffset(text, f, 0);
  const blockEnd = caretOffset(text, l, lines[l].length);
  if (l < lines.length - 1) return { start, end: blockEnd + 1, caret: start };
  if (f > 0) return { start: start - 1, end: blockEnd, caret: start - 1 };
  return { start: 0, end: blockEnd, caret: 0 };
}

/** 删一行：与多行版同一规则，块大小为 1。 */
export function deleteLine(
  text: string,
  index: number,
): { start: number; end: number; caret: number } {
  return deleteLines(text, index, index);
}

/**
 * 把 [first, last] 整块上移（delta<0）/ 下移（delta>0）一行，与相邻行交换；
 * 已顶到首 / 底则 null。不修改入参。
 */
export function moveLines<T>(
  list: readonly T[],
  first: number,
  last: number,
  delta: number,
): T[] | null {
  if (list.length === 0) return null;
  const f = clamp(Math.min(first, last), 0, list.length - 1);
  const l = clamp(Math.max(first, last), f, list.length - 1);
  const neighbour = delta < 0 ? f - 1 : l + 1;
  if (neighbour < 0 || neighbour >= list.length) return null;
  const out = list.slice();
  const [swapped] = out.splice(neighbour, 1);
  out.splice(delta < 0 ? l : f, 0, swapped);
  return out;
}
