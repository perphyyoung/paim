/**
 * 笔记主页搜索高亮：把标题展示文本与正文纯文本切成命中 / 非命中断。
 * 后端已按 title / plain_text 过滤，这里只负责把已命中的查询词可视化，不改查询结果。
 */
import { noteDisplayTitle } from "./noteMarkdown";
import type { ParsedSearch } from "@/utils/searchQuery";

export interface SearchSegment {
  text: string;
  hit: boolean;
}

export interface NoteSearchView {
  titleSegments: SearchSegment[];
  bodySegments: SearchSegment[];
}

interface TextRange {
  start: number;
  end: number;
}

const BODY_BEFORE = 20;
const BODY_AFTER = 80;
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

function matchRanges(text: string, query: ParsedSearch): TextRange[] {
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

function bodyExcerpt(text: string, hit: TextRange): { text: string; offset: number } {
  const start = Math.max(0, hit.start - BODY_BEFORE);
  const end = Math.min(text.length, Math.max(hit.end, hit.start + BODY_AFTER));
  return {
    text: `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`,
    offset: start - (start > 0 ? 1 : 0),
  };
}

function bodySegments(text: string, query: ParsedSearch): SearchSegment[] {
  const ranges = matchRanges(text, query);
  if (!ranges.length) return [];
  const excerpt = bodyExcerpt(text, ranges[0]);
  const local = ranges
    .filter((range) => range.start < excerpt.offset + excerpt.text.length)
    .map((range) => ({
      start: Math.max(0, range.start - excerpt.offset),
      end: Math.min(excerpt.text.length, range.end - excerpt.offset),
    }))
    .filter((range) => range.end > range.start);
  return splitByRanges(excerpt.text, local);
}

export function buildNoteSearchView(
  note: { title: string; plain_text: string },
  query: ParsedSearch,
): NoteSearchView {
  const title = noteDisplayTitle(note);
  return {
    titleSegments: splitByRanges(title, matchRanges(title, query)),
    bodySegments: bodySegments(note.plain_text, query),
  };
}
