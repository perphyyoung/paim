import { describe, expect, it } from "vitest";
import { buildNoteSearchView } from "./noteSearchHighlight";

const note = {
  title: "搜索标题词",
  plain_text: "开头一段正文，正文命中词在中间，后面还有内容。",
};

describe("buildNoteSearchView", () => {
  it("子串命中标题和正文，分别生成高亮片段", () => {
    const view = buildNoteSearchView(note, { search: "命中词", mode: "Substring" });

    expect(view.titleSegments).toEqual([{ text: "搜索标题词", hit: false }]);
    expect(view.bodySegments.filter((seg) => seg.hit).map((seg) => seg.text)).toEqual(["命中词"]);
    expect(view.bodySegments.map((seg) => seg.text).join("")).toContain("正文命中词在中间");
  });

  it("标题命中时高亮标题，正文无命中则不显示片段", () => {
    const view = buildNoteSearchView(note, { search: "标题", mode: "Substring" });

    expect(view.titleSegments.filter((seg) => seg.hit).map((seg) => seg.text)).toEqual(["标题"]);
    expect(view.bodySegments).toEqual([]);
  });

  it("正则命中标题和正文，大小写敏感", () => {
    const view = buildNoteSearchView(
      { title: "Alpha note", plain_text: "body Alpha tail" },
      { search: "Alpha", mode: "Regex" },
    );

    expect(view.titleSegments.filter((seg) => seg.hit).map((seg) => seg.text)).toEqual(["Alpha"]);
    expect(view.bodySegments.filter((seg) => seg.hit).map((seg) => seg.text)).toEqual(["Alpha"]);

    const lower = buildNoteSearchView(note, { search: "ALPHA", mode: "Regex" });
    expect(lower.titleSegments.some((seg) => seg.hit)).toBe(false);
  });

  it("非法正则不抛错、不高亮", () => {
    const view = buildNoteSearchView(note, { search: "(?=x)", mode: "Regex" });

    expect(view.titleSegments.every((seg) => !seg.hit)).toBe(true);
    expect(view.bodySegments).toEqual([]);
  });

  it("空查询不高亮", () => {
    const view = buildNoteSearchView(note, { search: "", mode: "Substring" });

    expect(view.titleSegments).toEqual([{ text: "搜索标题词", hit: false }]);
    expect(view.bodySegments).toEqual([]);
  });
});
