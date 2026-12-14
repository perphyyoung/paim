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

/** 单物理行内的引用着色；引用不含换行，逐行扫描与整段扫描等价。 */
function highlightLine(line: string): string {
  let result = "";
  let cursor = 0;
  while (cursor < line.length) {
    const next = findNextRef(line, cursor);
    if (!next) {
      result += escapeHtml(line.slice(cursor));
      break;
    }
    result += escapeHtml(line.slice(cursor, next.start));

    const kind = next.token.status === "valid" ? next.token.kind : "invalid";
    result += `<span class="note-source-ref note-source-ref-${kind}">${escapeHtml(next.token.raw)}</span>`;
    cursor = next.token.end;
  }
  return result;
}

/**
 * 渲染源码高亮层：按物理行（\n）切成独立 block，每行带 data-line 行号。
 * 软换行只增高该行、不新增行号；末尾 \n 切出的空行正好对应 textarea 的末尾空行。
 */
export function buildNoteSourceHtml(content: string): string {
  return content
    .split("\n")
    .map((line, index) => {
      const n = index + 1;
      return `<span class="note-source-line" data-line="${n}">${highlightLine(line)}</span>`;
    })
    .join("");
}
