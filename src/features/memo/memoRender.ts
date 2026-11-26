/**
 * 备忘录 Markdown → 安全 HTML。
 *
 * - 原始 HTML 关闭（markdown-it `html: false`），不执行用户输入的标签；
 * - 渲染后再经 DOMPurify 清洗（`v-html` 的必经步骤）；
 * - `[[paim:image:<id>]]` / `[[paim:prompt:<id>]]` 在 inline rule 里换成图片 / 提示词卡片；
 * - 目标缺失或已软删时输出 `memo-missing`，由页面置灰并拦截点击。
 */
import DOMPurify from "dompurify";
import MarkdownIt from "markdown-it";

export interface MemoImageRenderRef {
  id: string;
  src: string;
  file_name: string;
  is_deleted: boolean;
}

export interface MemoPromptRenderRef {
  id: string;
  title: string;
  content: string;
  is_deleted: boolean;
}

export interface MemoRenderEnv {
  images: Record<string, MemoImageRenderRef>;
  prompts: Record<string, MemoPromptRenderRef>;
}

const md = new MarkdownIt({
  html: false,
  linkify: false,
  breaks: true,
});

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

const REF_RE = /^\[\[paim:(image|prompt):([A-Za-z0-9_]+)\]\]/;

// 必须在 text 之前识别，否则 `[[...]]` 会被普通文本规则吃掉。
md.inline.ruler.before("text", "paim_ref", (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x5b || state.src.charCodeAt(state.pos + 1) !== 0x5b) {
    return false;
  }
  const match = state.src.slice(state.pos).match(REF_RE);
  if (!match) return false;
  if (silent) return true;
  const token = state.push("paim_ref", "", 0);
  token.meta = { kind: match[1] === "image" ? "image" : "prompt", id: match[2] };
  state.pos += match[0].length;
  return true;
});

md.renderer.rules.paim_ref = (tokens, idx, options, env) => {
  const meta = tokens[idx].meta as { kind: "image" | "prompt"; id: string };
  const refEnv = env as unknown as MemoRenderEnv;
  if (meta.kind === "image") {
    const ref = refEnv.images[meta.id];
    if (!ref || ref.is_deleted) return '<span class="memo-missing">图像已删除</span>';
    return `<img src="${escapeHtml(ref.src)}" alt="${escapeHtml(ref.file_name)}" data-memo-image="${escapeHtml(meta.id)}" class="memo-image" loading="lazy" decoding="async">`;
  }
  const ref = refEnv.prompts[meta.id];
  if (!ref || ref.is_deleted) return '<span class="memo-missing">提示词已删除</span>';
  const label = ref.title.trim() || "提示词";
  const content = ref.content.trim() || "（空）";
  return `<article class="memo-prompt-card" data-memo-prompt="${escapeHtml(meta.id)}"><h4><a href="#" class="memo-prompt-card__link">${escapeHtml(label)}</a></h4><p>${escapeHtml(content)}</p></article>`;
};

/** 渲染并清洗。调用方把结果交给 `v-html`。 */
export function renderMemoMarkdown(content: string, env: MemoRenderEnv): string {
  const html = md.render(content, env as unknown as Record<string, unknown>);
  return DOMPurify.sanitize(html, {
    ADD_ATTR: ["data-memo-image", "data-memo-prompt", "loading", "decoding"],
  });
}
