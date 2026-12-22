/**
 * 笔记 Markdown 的纯逻辑工具：引用占位符、插入、标题回退。
 *
 * 占位符由 paim 自己解析，不借用 Markdown 图片/链接语法：
 * - `[[paim:image:<id>]]`
 * - `[[paim:prompt:<id>]]`
 * 显示名不写进正文，渲染时按 id 从库里取（改名 / 合并后不过期）。
 */

export const IMAGE_HEIGHT = { min: 120, max: 720, step: 20, default: 420 } as const;

const REF_PATTERN = /\[\[paim:(image|prompt):([A-Za-z0-9_]+)(?:\?h=(\d+))?\]\]/g;
export const NOTE_REF_AT_RE = /^\[\[paim:(image|prompt):([A-Za-z0-9_]+)(?:\?h=(\d+))?\]\]/;
const IMAGE_REF_PATTERN = /\[\[paim:image:([A-Za-z0-9_]+)(?:\?h=(\d+))?\]\]/g;
const NOTE_REF_LOOSE_RE = /^(\[{0,2})paim:(image|prompt):([^?\s\]]*)(?:\?h=([^\s\]]*))?(\]{0,2})/;
const VALID_ID_RE = /^[A-Za-z0-9_]+$/;

export type NoteRefReason = "bad-open-bracket" | "bad-close-bracket" | "bad-id" | "bad-height";

export interface NoteRefScan {
  raw: string;
  start: number;
  end: number;
  status: "valid" | "invalid";
  kind: "image" | "prompt";
  id: string;
  height: number | null;
  reason?: NoteRefReason;
}

/** 只识别 paim:image / paim:prompt；中括号允许 0~2 个，由调用方统一判定错误原因。 */
export function scanNoteRef(content: string, start: number): NoteRefScan | null {
  if (start < 0 || start >= content.length) return null;
  const match = content.slice(start).match(NOTE_REF_LOOSE_RE);
  if (!match) return null;

  const [, open, kindValue, id, rawHeight, close] = match;
  let reason: NoteRefReason | undefined;
  if (open.length !== 2) reason = "bad-open-bracket";
  else if (close.length !== 2) reason = "bad-close-bracket";
  else if (!VALID_ID_RE.test(id)) reason = "bad-id";
  else if (rawHeight !== undefined && !/^\d+$/.test(rawHeight)) reason = "bad-height";

  return {
    raw: match[0],
    start,
    end: start + match[0].length,
    status: reason ? "invalid" : "valid",
    kind: kindValue as "image" | "prompt",
    id,
    height: rawHeight === undefined ? null : clampImageHeight(Number(rawHeight)),
    reason,
  };
}

/** 兼容旧调用：返回坏引用原文，合法引用返回 null。 */
export function matchMalformedNoteRef(content: string, start: number): string | null {
  const token = scanNoteRef(content, start);
  return token?.status === "invalid" ? token.raw : null;
}

export const NOTE_REF_ERROR_LABELS: Record<NoteRefReason, string> = {
  "bad-open-bracket": "引用格式错误：缺少左中括号",
  "bad-close-bracket": "引用格式错误：缺少右中括号",
  "bad-id": "引用格式错误：引用 id 无效",
  "bad-height": "引用格式错误：图像高度无效",
};

export interface NoteRefs {
  imageIds: string[];
  promptIds: string[];
}

/** 引用选择器返回项：id 用于写正文，渲染字段用于保存前预览。 */
export interface NotePickerItem {
  kind: "image" | "prompt";
  id: string;
  file_name?: string;
  relative_path?: string;
  title?: string;
  content?: string;
}

/** 按首次出现顺序提取去重后的引用 id。 */
export function extractNoteRefs(content: string): NoteRefs {
  const imageIds: string[] = [];
  const promptIds: string[] = [];
  const seenImages = new Set<string>();
  const seenPrompts = new Set<string>();
  for (const match of content.matchAll(REF_PATTERN)) {
    const kind = match[1];
    const id = match[2];
    if (!id) continue;
    if (kind === "image") {
      if (!seenImages.has(id)) {
        seenImages.add(id);
        imageIds.push(id);
      }
    } else if (!seenPrompts.has(id)) {
      seenPrompts.add(id);
      promptIds.push(id);
    }
  }
  return { imageIds, promptIds };
}

export interface NoteImageOccurrence {
  id: string;
  height: number | null;
  start: number;
  end: number;
  full: string;
  run: string;
}

export interface NoteRefOccurrence {
  index: number;
  kind: "image" | "prompt";
  id: string;
  height: number | null;
  start: number;
  end: number;
  full: string;
  run: string;
}

/** 全部引用实例：按源码顺序编号，重复 id 也有独立 index。 */
export function getNoteRefOccurrences(content: string): NoteRefOccurrence[] {
  const imageRuns = new Map(getImageOccurrences(content).map((item) => [item.start, item.run]));
  return Array.from(content.matchAll(REF_PATTERN)).map((match, index) => ({
    index,
    kind: match[1] as "image" | "prompt",
    id: match[2],
    height: match[3] === undefined ? null : clampImageHeight(Number(match[3])),
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
    full: match[0],
    run: imageRuns.get(match.index ?? 0) ?? "",
  }));
}

/** 源码光标 offset（闭区间）命中的引用 occurrence；非引用 / 坏引用返回 null。 */
export function findNoteRefAtOffset(content: string, offset: number): NoteRefOccurrence | null {
  return (
    getNoteRefOccurrences(content).find((ref) => offset >= ref.start && offset <= ref.end) ?? null
  );
}

/** 某次出现的重复信息：同一 kind:id 的第几次 / 共几次。 */
export interface NoteRefDupInfo {
  ordinal: number;
  total: number;
}

/** 按引用身份（kind + id）统计重复序位；下标与 getNoteRefOccurrences 的 index 对齐。 */
export function countNoteRefDups(content: string): Map<number, NoteRefDupInfo> {
  const occurrences = getNoteRefOccurrences(content);
  const totals = new Map<string, number>();
  const keyOf = (item: NoteRefOccurrence) => `${item.kind}:${item.id}`;
  for (const item of occurrences) {
    const key = keyOf(item);
    totals.set(key, (totals.get(key) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  const result = new Map<number, NoteRefDupInfo>();
  for (const item of occurrences) {
    const key = keyOf(item);
    const ordinal = (seen.get(key) ?? 0) + 1;
    seen.set(key, ordinal);
    result.set(item.index, { ordinal, total: totals.get(key) ?? 1 });
  }
  return result;
}

/** 只移动引用片段，保留正文与空行；to 是移动后的最终下标。 */
export function reorderNoteRefs(content: string, from: number, to: number): string {
  const refs = getNoteRefOccurrences(content);
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= refs.length ||
    to >= refs.length ||
    !Number.isInteger(from) ||
    !Number.isInteger(to)
  ) {
    return content;
  }
  const snippets = refs.map((ref) => ref.full);
  const [moved] = snippets.splice(from, 1);
  snippets.splice(to, 0, moved);
  let result = "";
  let cursor = 0;
  refs.forEach((ref, index) => {
    result += content.slice(cursor, ref.start);
    result += snippets[index];
    cursor = ref.end;
  });
  return result + content.slice(cursor);
}

export function clampImageHeight(value: number): number {
  const rounded = Math.round(value / IMAGE_HEIGHT.step) * IMAGE_HEIGHT.step;
  return Math.min(IMAGE_HEIGHT.max, Math.max(IMAGE_HEIGHT.min, rounded));
}

function formatImageSnippet(id: string, height: number | null): string {
  return height === null
    ? `[[paim:image:${id}]]`
    : `[[paim:image:${id}?h=${clampImageHeight(height)}]]`;
}

/** 同一段落里仅用空格 / 制表符分隔的连续图像算同一行。 */
export function getImageOccurrences(content: string): NoteImageOccurrence[] {
  const matches = Array.from(content.matchAll(IMAGE_REF_PATTERN));
  let run = -1;
  let previousEnd = -1;
  return matches.map((match, index) => {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (index === 0 || !/^[ \t]*$/.test(content.slice(previousEnd, start))) run += 1;
    previousEnd = end;
    const rawHeight = match[2] === undefined ? null : Number(match[2]);
    return {
      id: match[1],
      height:
        rawHeight === null || !Number.isFinite(rawHeight) ? null : clampImageHeight(rawHeight),
      start,
      end,
      full: match[0],
      run: `img-run-${run}`,
    };
  });
}

export function getImageGroupHeight(content: string, occurrence: number): number | null {
  const occurrences = getImageOccurrences(content);
  const target = occurrences[occurrence];
  if (!target) return null;
  const group = occurrences.filter((item) => item.run === target.run);
  return group.find((item) => item.height !== null)?.height ?? null;
}

/** 同一行图像共用高度；替换时从后往前，避免前面的偏移影响后面的索引。 */
export function setImageGroupHeight(
  content: string,
  occurrence: number,
  height: number | null,
): string {
  const occurrences = getImageOccurrences(content);
  const target = occurrences[occurrence];
  if (!target) return content;
  let result = content;
  for (const item of occurrences.filter((item) => item.run === target.run).reverse()) {
    const replacement = formatImageSnippet(item.id, height);
    result = result.slice(0, item.start) + replacement + result.slice(item.end);
  }
  return result;
}

export function buildImageSnippet(id: string): string {
  return formatImageSnippet(id, null);
}

export function buildPromptSnippet(id: string): string {
  return `[[paim:prompt:${id}]]`;
}

/** 连续图像放同一段并用空格分隔，以便渲染为并排；提示词各占一段。 */
export function buildNoteRefBlock(items: NotePickerItem[]): string {
  if (items.length === 0) return "";
  const blocks: string[] = [];
  let images: string[] = [];
  const flushImages = () => {
    if (images.length === 0) return;
    blocks.push(images.join(" "));
    images = [];
  };
  for (const item of items) {
    if (item.kind === "image") images.push(buildImageSnippet(item.id));
    else {
      flushImages();
      blocks.push(buildPromptSnippet(item.id));
    }
  }
  flushImages();
  return blocks.join("\n\n");
}

/** 块级插入：只在与相邻正文之间保留一个空行，并归一化已有连续空行。 */
export function insertNoteRefBlockAtCursor(
  text: string,
  block: string,
  start: number,
  end = start,
): { text: string; caret: number } {
  if (!block) return { text, caret: Math.max(0, Math.min(start, text.length)) };
  const from = Math.max(0, Math.min(start, text.length));
  const to = Math.max(from, Math.min(end, text.length));
  const left = text.slice(0, from).replace(/\n+$/, "");
  const right = text.slice(to).replace(/^\n+/, "");
  const leftSep = left.length === 0 ? "" : "\n\n";
  const rightSep = right.length === 0 ? "" : "\n\n";
  const insertion = `${leftSep}${block}${rightSep}`;
  return {
    text: left + insertion + right,
    caret: left.length + leftSep.length + block.length,
  };
}

/** 在选区位置插入；返回新文本与新光标位置。 */
export function insertAtCursor(
  text: string,
  insertion: string,
  start: number,
  end = start,
): { text: string; caret: number } {
  const from = Math.max(0, Math.min(start, text.length));
  const to = Math.max(from, Math.min(end, text.length));
  return {
    text: text.slice(0, from) + insertion + text.slice(to),
    caret: from + insertion.length,
  };
}

/** 列表标题回退：标题 → 正文首行 → 无标题（提示词卡片用 content 作正文）。 */
export function noteDisplayTitle(note: {
  title: string;
  plain_text?: string;
  content?: string;
}): string {
  const title = note.title.trim();
  if (title) return title;
  const source = note.plain_text ?? note.content ?? "";
  const firstLine = source.split("\n").find((line) => line.trim());
  if (!firstLine) return "无标题";
  const text = firstLine.trim();
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}
