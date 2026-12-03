/** 搜索命中跳转：在 Markdown 预览 DOM 中定位文本、滚动并临时高亮。 */
import { findTextRanges } from "./noteSearchHighlight";
import { scrollBehavior, scrollElementToAsync } from "@/utils/scroll";
import type { ParsedSearch } from "@/utils/searchQuery";

interface HighlightRegistry {
  delete(name: string): void;
  set(name: string, value: unknown): void;
}

const HIGHLIGHT_NAME = "note-search-hit";

function previewTextNodes(root: HTMLElement): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || !node.textContent?.trim()) return NodeFilter.FILTER_REJECT;
      if (
        parent.closest(
          "button, [data-note-ref-index], .note-md-status, .note-invalid-ref, [aria-hidden='true']",
        )
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    nodes.push(node as Text);
    node = walker.nextNode();
  }
  return nodes;
}

function offsetToNode(nodes: Text[], offset: number): { node: Text; offset: number } | null {
  let cursor = 0;
  for (const node of nodes) {
    const end = cursor + node.data.length;
    if (offset >= cursor && offset <= end) return { node, offset: offset - cursor };
    cursor = end;
  }
  return null;
}

export function findPreviewHitRange(
  root: HTMLElement,
  query: ParsedSearch,
  ordinal: number,
): Range | null {
  const nodes = previewTextNodes(root);
  if (!nodes.length) return null;
  const text = nodes.map((node) => node.data).join("");
  const ranges = findTextRanges(text, query);
  if (!ranges.length) return null;
  const match = ranges[Math.max(0, ordinal - 1)] ?? ranges[0];
  const start = offsetToNode(nodes, match.start);
  const end = offsetToNode(nodes, match.end);
  if (!start || !end) return null;
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return range;
}

export interface PreviewHighlight {
  clear(): void;
}

/** CSS Custom Highlight 优先；不支持时退化为临时 <mark>，不做 innerHTML 拼接。 */
export function highlightPreviewRange(range: Range, durationMs = 3000): PreviewHighlight {
  const registry = (CSS as unknown as { highlights?: HighlightRegistry }).highlights;
  const HighlightCtor = (
    globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }
  ).Highlight;
  let mark: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  if (registry && HighlightCtor) {
    registry.delete(HIGHLIGHT_NAME);
    registry.set(HIGHLIGHT_NAME, new HighlightCtor(range));
    return {
      clear() {
        registry.delete(HIGHLIGHT_NAME);
        if (timer) clearTimeout(timer);
      },
    };
  }

  if (
    range.startContainer === range.endContainer &&
    range.startContainer.nodeType === Node.TEXT_NODE
  ) {
    mark = document.createElement("mark");
    mark.className = "note-search-hit-mark";
    try {
      range.surroundContents(mark);
    } catch {
      mark = null;
    }
  }

  const clear = () => {
    if (mark?.parentNode) {
      const parent = mark.parentNode;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      parent.removeChild(mark);
      parent.normalize();
      mark = null;
    }
    if (timer) clearTimeout(timer);
  };
  if (mark) timer = setTimeout(clear, durationMs);
  return { clear };
}

export async function scrollPreviewToRange(preview: HTMLElement, range: Range): Promise<void> {
  const rect = range.getBoundingClientRect();
  const previewRect = preview.getBoundingClientRect();
  const top = preview.scrollTop + rect.top - previewRect.top - preview.clientHeight / 3;
  await scrollElementToAsync(preview, { top: Math.max(0, top), behavior: scrollBehavior() });
}
