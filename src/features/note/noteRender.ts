/**
 * 笔记 Markdown → 安全 HTML。
 *
 * - 原始 HTML 关闭（markdown-it `html: false`），不执行用户输入的标签；
 * - 渲染后再经 DOMPurify 清洗（`v-html` 的必经步骤）；
 * - `[[paim:image:<id>]]`（可选 `?h=<px>`）/ `[[paim:prompt:<id>]]` 在 inline rule 里换成图片 / 提示词卡片；
 * - 目标缺失或已软删时输出 `note-missing`，由页面置灰并拦截点击。
 */
import DOMPurify from "dompurify";
import MarkdownIt, { type Token } from "markdown-it";
import {
  countNoteRefDups,
  getImageOccurrences,
  NOTE_REF_ERROR_LABELS,
  scanNoteRef,
  type NoteRefDupInfo,
} from "./noteMarkdown";

export interface NoteImageRenderRef {
  id: string;
  src: string;
  file_name: string;
  is_deleted: boolean;
}

export interface NotePromptRenderRef {
  id: string;
  title: string;
  content: string;
  is_deleted: boolean;
}

export interface NoteRenderEnv {
  images: Record<string, NoteImageRenderRef>;
  prompts: Record<string, NotePromptRenderRef>;
  sourceLinked?: boolean;
}

export interface NoteImageResizeRequest {
  id: string;
  occurrence: number;
  run: string;
  height: number | null;
  rect: { x: number; y: number; width: number; height: number; bottom: number };
}

interface NoteRenderInternalEnv extends NoteRenderEnv {
  imageOccurrence: number;
  refIndex: number;
  imageRuns: string[];
  /** 按 refIndex 索引的重复信息；total <= 1 不渲染角标 */
  dups: Map<number, NoteRefDupInfo>;
}

const md = new MarkdownIt({
  html: false,
  linkify: false,
  breaks: true,
});

// 源码行锚点：块级元素输出 1-based 源码起止行（物理行，含空行），供分栏双向滚动同步对齐。
const defaultRenderToken = md.renderer.renderToken.bind(md.renderer);
md.renderer.renderToken = (tokens, idx, options) => {
  const token = tokens[idx];
  if (token.map && token.nesting !== -1) {
    token.attrSet("data-source-line", String(token.map[0] + 1));
    token.attrSet("data-source-end-line", String(token.map[1]));
  }
  return defaultRenderToken(tokens, idx, options);
};

/// fence / code_block 走自定义渲染规则，不读 attrs，直接在首个标签上补行号属性。
function withSourceLineAttrs(token: Token, html: string): string {
  if (!token.map) return html;
  return html.replace(
    /^<([a-zA-Z][\w-]*)/,
    `<$1 data-source-line="${token.map[0] + 1}" data-source-end-line="${token.map[1]}"`,
  );
}

const defaultFenceRule = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, idx, options, env, self) =>
  withSourceLineAttrs(tokens[idx], defaultFenceRule(tokens, idx, options, env, self));

const defaultCodeBlockRule = md.renderer.rules.code_block!;
md.renderer.rules.code_block = (tokens, idx, options, env, self) =>
  withSourceLineAttrs(tokens[idx], defaultCodeBlockRule(tokens, idx, options, env, self));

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

/** 重复引用角标：文字 + title 双重语义，不依赖单一颜色；total<=1 不渲染。 */
function dupBadge(dup: NoteRefDupInfo | undefined): string {
  if (!dup || dup.total <= 1) return "";
  return `<span class="note-ref-dup" title="本笔记第 ${dup.ordinal} 次引用，共 ${dup.total} 次">重复 ${dup.ordinal}/${dup.total}</span>`;
}

function openDetailButton(kind: "image" | "prompt", id: string, name: string): string {
  const label = kind === "image" ? "在图像详情页打开" : "在提示词详情页打开";
  const attr = kind === "image" ? "data-note-open-image" : "data-note-open-prompt";
  return `<button type="button" class="note-ref-open icon-open-detail" ${attr}="${escapeHtml(id)}" aria-label="${label}：${escapeHtml(name)}" title="${label}"></button>`;
}

function dragHandle(index: number, label: string): string {
  return `<button type="button" class="note-ref-open note-ref-drag" data-note-ref-drag="${index}" aria-label="调整排序：${escapeHtml(label)}" aria-pressed="false" title="拖拽排序"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/></svg></button>`;
}

function locateSourceButton(index: number, label: string, enabled: boolean): string {
  if (!enabled) return "";
  return `<button type="button" class="note-ref-open note-ref-locate" data-note-locate-ref="${index}" aria-label="在源码中定位：${escapeHtml(label)}" title="在源码中定位"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h10M4 18h7"/></svg></button>`;
}

function resizeImageButton(
  id: string,
  name: string,
  occurrence: number,
  run: string,
  height: number | null,
): string {
  return `<button type="button" class="note-ref-open note-image-height" data-note-resize-image="${escapeHtml(id)}" data-note-image-index="${occurrence}" data-note-image-run="${escapeHtml(run)}" data-note-image-height="${height ?? ""}" aria-label="调整图像高度：${escapeHtml(name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="h-4 w-4" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M8 7h8M8 17h8M12 3v18m0-18l-3 3m3-3 3 3m-3 15-3-3m3 3 3-3" /></svg></button>`;
}

// 必须在 text 之前识别，否则 `[[...]]` 会被普通文本规则吃掉。
md.inline.ruler.before("text", "paim_ref", (state, silent) => {
  const ref = scanNoteRef(state.src, state.pos);
  if (!ref) return false;
  if (silent) return true;

  if (ref.status === "invalid") {
    const invalid = state.push("paim_invalid_ref", "", 0);
    invalid.meta = { raw: ref.raw, reason: ref.reason };
    state.pos = ref.end;
    return true;
  }

  const token = state.push("paim_ref", "", 0);
  const env = (state as unknown as { env: NoteRenderInternalEnv }).env;
  const index = env.refIndex++;
  const dup = env.dups.get(index);
  if (ref.kind === "image") {
    const occurrence = env.imageOccurrence++;
    token.meta = {
      kind: ref.kind,
      id: ref.id,
      index,
      occurrence,
      run: env.imageRuns[occurrence] ?? `img-run-${occurrence}`,
      height: ref.height,
      dup,
    };
  } else {
    token.meta = { kind: ref.kind, id: ref.id, index, dup };
  }
  state.pos = ref.end;
  return true;
});

function isImageRef(token: Token): boolean {
  return (
    token.type === "paim_ref" && (token.meta as { kind?: string } | undefined)?.kind === "image"
  );
}

function isBlankText(token: Token): boolean {
  return token.type === "text" && token.content.trim() === "";
}

const defaultRenderInline = md.renderer.renderInline.bind(md.renderer);
md.renderer.renderInline = (tokens, options, env) => {
  let result = "";
  let imageRow = "";
  const flushImageRow = () => {
    if (imageRow) result += `<span class="note-image-row">${imageRow.trim()}</span>`;
    imageRow = "";
  };
  for (const token of tokens) {
    if (isImageRef(token) || (imageRow && isBlankText(token))) {
      imageRow += defaultRenderInline([token], options, env);
      continue;
    }
    flushImageRow();
    result += defaultRenderInline([token], options, env);
  }
  flushImageRow();
  return result;
};

md.renderer.rules.paim_ref = (tokens, idx, options, env) => {
  const meta = tokens[idx].meta as {
    kind: "image" | "prompt";
    id: string;
    index: number;
    occurrence?: number;
    run?: string;
    height?: number | null;
    dup?: NoteRefDupInfo;
  };
  const refEnv = env as unknown as NoteRenderEnv;
  if (meta.kind === "image") {
    const ref = refEnv.images[meta.id];
    if (!ref || ref.is_deleted) return '<span class="note-missing">图像已删除</span>';
    const occurrence = meta.occurrence ?? 0;
    const run = meta.run ?? `img-run-${occurrence}`;
    const height = meta.height ?? null;
    const style = height === null ? "" : ` style="height:${height}px;max-height:none"`;
    const controls =
      dragHandle(meta.index, ref.file_name) +
      resizeImageButton(meta.id, ref.file_name, occurrence, run, height) +
      locateSourceButton(meta.index, ref.file_name, !!refEnv.sourceLinked) +
      openDetailButton("image", meta.id, ref.file_name);
    return `<span class="note-image-card" data-note-ref-index="${meta.index}" data-note-ref-kind="image"><img src="${escapeHtml(ref.src)}" alt="${escapeHtml(ref.file_name)}" class="note-image" loading="lazy" decoding="async"${style}>${dupBadge(meta.dup)}${controls}</span>`;
  }
  const ref = refEnv.prompts[meta.id];
  if (!ref || ref.is_deleted) return '<span class="note-missing">提示词已删除</span>';
  const label = ref.title.trim() || "提示词";
  const content = ref.content.trim() || "（空）";
  return `<article class="note-prompt-card" data-note-ref-index="${meta.index}" data-note-ref-kind="prompt"><header class="note-prompt-head"><h4>${escapeHtml(label)}</h4>${dupBadge(meta.dup)}</header><p>${escapeHtml(content)}</p>${dragHandle(meta.index, label)}${locateSourceButton(meta.index, label, !!refEnv.sourceLinked)}${openDetailButton("prompt", meta.id, label)}</article>`;
};

md.renderer.rules.paim_invalid_ref = (tokens, idx) => {
  const meta = tokens[idx].meta as
    | { raw?: string; reason?: keyof typeof NOTE_REF_ERROR_LABELS }
    | undefined;
  const raw = meta?.raw ?? "";
  const reason = meta?.reason ? NOTE_REF_ERROR_LABELS[meta.reason] : "引用格式错误";
  return `<span class="note-invalid-ref" data-note-invalid-ref title="${reason}">${escapeHtml(raw)}</span>`;
};

/** 渲染并清洗。调用方把结果交给 `v-html`。 */
export function renderNoteMarkdown(content: string, env: NoteRenderEnv): string {
  try {
    const internalEnv: NoteRenderInternalEnv = {
      ...env,
      imageOccurrence: 0,
      refIndex: 0,
      imageRuns: getImageOccurrences(content).map((item) => item.run),
      dups: countNoteRefDups(content),
    };
    const html = md.render(content, internalEnv as unknown as Record<string, unknown>);
    return DOMPurify.sanitize(html, {
      ADD_ATTR: [
        "data-note-open-image",
        "data-note-open-prompt",
        "data-note-resize-image",
        "data-note-image-index",
        "data-note-image-run",
        "data-note-image-height",
        "data-note-ref-index",
        "data-note-ref-kind",
        "data-note-ref-drag",
        "data-note-locate-ref",
        "data-note-invalid-ref",
        "data-source-line",
        "data-source-end-line",
        "loading",
        "decoding",
      ],
    });
  } catch {
    return '<p class="note-render-failed">预览渲染失败，请检查 Markdown 源码</p>';
  }
}
