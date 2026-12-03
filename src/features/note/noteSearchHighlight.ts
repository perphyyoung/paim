/**
 * 笔记搜索高亮：把已命中的查询词切成命中 / 非命中断，并生成搜索面板用的命中卡数据。
 * 后端已按 title / plain_text 过滤，这里只负责可视化，不改查询结果。
 */
import { noteDisplayTitle } from "./noteMarkdown";
import type { ParsedSearch } from "@/utils/searchQuery";

export interface SearchSegment {
  text: string;
  hit: boolean;
}

export interface SearchableNote {
  id: string;
  title: string;
  plain_text: string;
}

export type NoteSearchField = "title" | "body";

export interface NoteSearchHit {
  note: SearchableNote;
  field: NoteSearchField;
  /** 在该字段内的第几处命中（1 起） */
  ordinalInNote: number;
  /** 命中在字段源文本中的字符范围 */
  start: number;
  end: number;
  titleSegments: SearchSegment[];
  /** 正文命中片段：上一行 / 命中行 / 下一行，固定三行 */
  snippetLines: SearchSegment[][];
}

export interface NoteSearchView {
  titleSegments: SearchSegment[];
  hits: NoteSearchHit[];
}

export interface NoteSearchJumpPayload {
  note: SearchableNote;
  field: NoteSearchField;
  ordinalInNote: number;
  query: ParsedSearch;
}

export interface TextRange {
  start: number;
  end: number;
}

const MAX_MATCHES = 100;

function substringRanges(text: string, search: string): TextRange[] {
  const needle = search.toLowerCase();
  const haystack = text.toLowerCase();
  const ranges: TextRange[] = [];
  let from = 0;
  while (ranges.length < MAX_MATCHES) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) break;
    ranges.push({ start: at, end: at + search.length });
    from = at + Math.max(search.length, 1);
  }
  return ranges;
}

function regexRanges(text: string, pattern: string): TextRange[] {
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, "g");
  } catch {
    return [];
  }
  const ranges: TextRange[] = [];
  let match: RegExpExecArray | null;
  while (ranges.length < MAX_MATCHES && (match = regex.exec(text)) !== null) {
    if (match[0].length === 0) {
      regex.lastIndex += 1;
      continue;
    }
    ranges.push({ start: match.index, end: match.index + match[0].length });
  }
  return ranges;
}

/** 当前查询在文本中的全部命中范围；子串大小写不敏感，正则与后端一致保持大小写敏感。 */
export function findTextRanges(text: string, query: ParsedSearch): TextRange[] {
  if (!query.search || !text) return [];
  return query.mode === "Regex"
    ? regexRanges(text, query.search)
    : substringRanges(text, query.search);
}

function splitByRanges(text: string, ranges: TextRange[]): SearchSegment[] {
  if (!text) return [];
  if (!ranges.length) return [{ text, hit: false }];
  const segments: SearchSegment[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start > cursor) segments.push({ text: text.slice(cursor, range.start), hit: false });
    segments.push({ text: text.slice(range.start, range.end), hit: true });
    cursor = range.end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), hit: false });
  return segments;
}

interface TextLine {
  text: string;
  start: number;
  end: number;
}

function splitLines(text: string): TextLine[] {
  const lines: TextLine[] = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    lines.push({ text: line, start: offset, end: offset + line.length });
    offset += line.length + 1;
  }
  return lines;
}

function hitLineIndex(lines: TextLine[], focus: TextRange): number {
  const index = lines.findIndex((line) => focus.start >= line.start && focus.start < line.end);
  return index >= 0 ? index : 0;
}

/** 命中行固定在第二行；首尾不足时用空行补齐。 */
function snippetLines(text: string, focus: TextRange, ranges: TextRange[]): SearchSegment[][] {
  const lines = splitLines(text);
  const index = hitLineIndex(lines, focus);
  return [-1, 0, 1].map((delta) => {
    const line = lines[index + delta];
    if (!line) return [{ text: "", hit: false }];
    const local = ranges
      .map((range) => ({
        start: Math.max(range.start, line.start),
        end: Math.min(range.end, line.end),
      }))
      .filter((range) => range.end > range.start)
      .map((range) => ({ start: range.start - line.start, end: range.end - line.start }));
    return splitByRanges(line.text, local);
  });
}

export function buildNoteSearchView(note: SearchableNote, query: ParsedSearch): NoteSearchView {
  const title = noteDisplayTitle(note);
  const titleRanges = findTextRanges(title, query);
  const titleSegments = splitByRanges(title, titleRanges);
  const bodyRanges = findTextRanges(note.plain_text, query);
  const hits: NoteSearchHit[] = [];

  for (const [i, range] of findTextRanges(note.title, query).entries()) {
    hits.push({
      note,
      field: "title",
      ordinalInNote: i + 1,
      start: range.start,
      end: range.end,
      titleSegments,
      snippetLines: [],
    });
  }

  for (const [i, range] of bodyRanges.entries()) {
    hits.push({
      note,
      field: "body",
      ordinalInNote: i + 1,
      start: range.start,
      end: range.end,
      titleSegments,
      snippetLines: snippetLines(note.plain_text, range, bodyRanges),
    });
  }

  return { titleSegments, hits };
}
