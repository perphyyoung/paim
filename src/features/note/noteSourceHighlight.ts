/**
 * 笔记源码占位符高亮：合法引用按类型着色，坏引用标红并保留原文。
 * 纯字符串输出，供 textarea 后面的 aria-hidden 高亮层使用。
 */
import { matchMalformedNoteRef, NOTE_REF_AT_RE } from "./noteMarkdown";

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

export function buildNoteSourceHtml(content: string): string {
  let result = "";
  let cursor = 0;
  while (cursor < content.length) {
    const start = content.indexOf("[[paim:", cursor);
    if (start < 0) {
      result += escapeHtml(content.slice(cursor));
      break;
    }
    result += escapeHtml(content.slice(cursor, start));

    const rest = content.slice(start);
    const valid = rest.match(NOTE_REF_AT_RE)?.[0] ?? null;
    const raw = valid ?? matchMalformedNoteRef(content, start);
    if (!raw) {
      result += escapeHtml("[[paim:");
      cursor = start + "[[paim:".length;
      continue;
    }

    const kind = valid?.startsWith("[[paim:image:") ? "image" : valid ? "prompt" : "invalid";
    result += `<span class="note-source-ref note-source-ref-${kind}">${escapeHtml(raw)}</span>`;
    cursor = start + raw.length;
  }
  return `${result}\n`;
}
