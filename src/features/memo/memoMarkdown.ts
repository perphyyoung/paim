/**
 * 备忘录 Markdown 的纯逻辑工具：引用占位符、插入、标题回退。
 *
 * 占位符由 paim 自己解析，不借用 Markdown 图片/链接语法：
 * - `[[paim:image:<id>]]`
 * - `[[paim:prompt:<id>]]`
 * 显示名不写进正文，渲染时按 id 从库里取（改名 / 合并后不过期）。
 */

const REF_PATTERN = /\[\[paim:(image|prompt):([A-Za-z0-9_]+)\]\]/g;

export interface MemoRefs {
  imageIds: string[];
  promptIds: string[];
}

/** 引用选择器返回项：id 用于写正文，渲染字段用于保存前预览。 */
export interface MemoPickerItem {
  kind: "image" | "prompt";
  id: string;
  file_name?: string;
  relative_path?: string;
  title?: string;
  content?: string;
}

/** 按首次出现顺序提取去重后的引用 id。 */
export function extractMemoRefs(content: string): MemoRefs {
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

export function buildImageSnippet(id: string): string {
  return `[[paim:image:${id}]]`;
}

export function buildPromptSnippet(id: string): string {
  return `[[paim:prompt:${id}]]`;
}

/** 连续图像放同一段并用空格分隔，以便渲染为并排；提示词各占一段。 */
export function buildMemoRefBlock(items: MemoPickerItem[]): string {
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
  return `\n\n${blocks.join("\n\n")}\n\n`;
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
export function memoDisplayTitle(memo: {
  title: string;
  plain_text?: string;
  content?: string;
}): string {
  const title = memo.title.trim();
  if (title) return title;
  const source = memo.plain_text ?? memo.content ?? "";
  const firstLine = source.split("\n").find((line) => line.trim());
  if (!firstLine) return "无标题";
  const text = firstLine.trim();
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}
