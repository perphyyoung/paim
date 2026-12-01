/**
 * 笔记源码占位符高亮：合法引用按类型着色，坏引用标红并保留原文。
 * 纯字符串输出，供 textarea 后面的 aria-hidden 高亮层使用。
 */
import { scanNoteRef, type NoteRefScan } from "./noteMarkdown";

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function findNextRef(content: string, from: number): { start: number; token: NoteRefScan } | null {
  let cursor = from;
  while (cursor < content.length) {
    const at = content.indexOf("paim:", cursor);
    if (at < 0) return null;
    let start = at;
    if (content[start - 1] === "[") {
      start -= 1;
      if (content[start - 1] === "[") start -= 1;
    }
    const token = scanNoteRef(content, Math.max(0, start));
    if (token) return { start: Math.max(0, start), token };
    cursor = at + "paim:".length;
  }
  return null;
}

export function buildNoteSourceHtml(content: string): string {
  let result = "";
  let cursor = 0;
  while (cursor < content.length) {
    const next = findNextRef(content, cursor);
    if (!next) {
      result += escapeHtml(content.slice(cursor));
      break;
    }
    result += escapeHtml(content.slice(cursor, next.start));

    const kind = next.token.status === "valid" ? next.token.kind : "invalid";
    result += `<span class="note-source-ref note-source-ref-${kind}">${escapeHtml(next.token.raw)}</span>`;
    cursor = next.token.end;
  }
  return `${result}\n`;
}
