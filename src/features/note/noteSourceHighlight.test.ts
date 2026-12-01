import { describe, expect, it } from "vitest";
import { buildNoteSourceHtml } from "./noteSourceHighlight";

describe("buildNoteSourceHtml", () => {
  it("合法图像与提示词引用分别着色", () => {
    const html = buildNoteSourceHtml("[[paim:image:i1]] [[paim:prompt:p1]]");
    expect(html).toContain('class="note-source-ref note-source-ref-image"');
    expect(html).toContain("[[paim:image:i1]]");
    expect(html).toContain('class="note-source-ref note-source-ref-prompt"');
    expect(html).toContain("[[paim:prompt:p1]]");
  });

  it("坏引用在同排合法引用前仍单独标红", () => {
    const html = buildNoteSourceHtml("[[paim:image:bad] [[paim:image:good]]");
    expect(html).toContain('class="note-source-ref note-source-ref-invalid"');
    expect(html).toContain("[[paim:image:bad]");
    expect(html).toContain('class="note-source-ref note-source-ref-image"');
    expect(html).toContain("[[paim:image:good]]");
  });

  it("前置中括号异常也高亮为坏引用", () => {
    const html = buildNoteSourceHtml("[paim:image:i1]] tail");
    expect(html).toContain('class="note-source-ref note-source-ref-invalid"');
    expect(html).toContain(">[paim:image:i1]]</span> tail");
  });

  it("高亮层不插入额外字符，坏引用保持原文", () => {
    const badRef = "[[paim:image:bad]";
    const html = buildNoteSourceHtml(`${badRef} tail`);
    expect(html).toContain(`>${badRef}</span>`);
    expect(html).not.toContain("note-source-ref-mark");
    expect(html).not.toContain(">!</span>");
    expect(html).toContain("</span> tail\n");
  });

  it("高亮文本与源码逐字一致", () => {
    const source =
      "开头\n\n[[paim:image:img_bad] [[paim:image:img_good]]\n\n[[paim:image:img_rzhom]] tail";
    const html = buildNoteSourceHtml(source);
    expect(html.replace(/<[^>]*>/g, "")).toBe(`${source}\n`);
  });

  it("转义普通文本中的 HTML", () => {
    const html = buildNoteSourceHtml("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
  });
});
