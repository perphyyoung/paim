import { describe, expect, it } from "vitest";
import { buildNoteSearchView, type SearchSegment } from "./noteSearchHighlight";

const note = {
  id: "n1",
  title: "搜索标题词",
  plain_text: "上一行\n正文命中词在中间\n下一行",
};

function lineText(line: SearchSegment[]): string {
  return line.map((seg) => seg.text).join("");
}

describe("buildNoteSearchView", () => {
  it("子串命中标题和正文，正文片段固定三行且命中行居中", () => {
    const view = buildNoteSearchView(note, { search: "命中词", mode: "Substring" });
    const bodyHit = view.hits.find((hit) => hit.field === "body");

    expect(view.titleSegments).toEqual([{ text: "搜索标题词", hit: false }]);
    expect(bodyHit?.snippetLines).toHaveLength(3);
    expect(bodyHit?.snippetLines.map(lineText)).toEqual(["上一行", "正文命中词在中间", "下一行"]);
    expect(bodyHit?.snippetLines[1].filter((seg) => seg.hit).map((seg) => seg.text)).toEqual([
      "命中词",
    ]);
  });

  it("命中第一行时补空行，命中行仍在第二行", () => {
    const view = buildNoteSearchView(
      { id: "n2", title: "T", plain_text: "命中词在第一行\n第二行\n第三行" },
      { search: "命中词", mode: "Substring" },
    );
    const bodyHit = view.hits.find((hit) => hit.field === "body");

    expect(bodyHit?.snippetLines.map(lineText)).toEqual(["", "命中词在第一行", "第二行"]);
    expect(bodyHit?.snippetLines[1].some((seg) => seg.hit)).toBe(true);
  });

  it("命中最后一行时补空行，命中行仍在第二行", () => {
    const view = buildNoteSearchView(
      { id: "n3", title: "T", plain_text: "第一行\n第二行\n命中词在最后一行" },
      { search: "命中词", mode: "Substring" },
    );
    const bodyHit = view.hits.find((hit) => hit.field === "body");

    expect(bodyHit?.snippetLines.map(lineText)).toEqual(["第二行", "命中词在最后一行", ""]);
    expect(bodyHit?.snippetLines[1].some((seg) => seg.hit)).toBe(true);
  });

  it("标题命中时不生成正文片段", () => {
    const view = buildNoteSearchView(note, { search: "标题", mode: "Substring" });

    expect(view.titleSegments.filter((seg) => seg.hit).map((seg) => seg.text)).toEqual(["标题"]);
    expect(view.hits.every((hit) => hit.field === "title")).toBe(true);
    expect(view.hits.every((hit) => hit.snippetLines.length === 0)).toBe(true);
  });

  it("正则命中标题和正文，大小写敏感", () => {
    const view = buildNoteSearchView(
      { id: "n4", title: "Alpha note", plain_text: "before\nbody Alpha tail\nafter" },
      { search: "Alpha", mode: "Regex" },
    );
    const bodyHit = view.hits.find((hit) => hit.field === "body");

    expect(view.titleSegments.filter((seg) => seg.hit).map((seg) => seg.text)).toEqual(["Alpha"]);
    expect(bodyHit?.snippetLines[1].filter((seg) => seg.hit).map((seg) => seg.text)).toEqual([
      "Alpha",
    ]);

    const lower = buildNoteSearchView(note, { search: "ALPHA", mode: "Regex" });
    expect(lower.hits).toHaveLength(0);
  });

  it("非法正则与空查询都不产生命中", () => {
    expect(buildNoteSearchView(note, { search: "(?=x)", mode: "Regex" }).hits).toEqual([]);
    expect(buildNoteSearchView(note, { search: "", mode: "Substring" }).hits).toEqual([]);
  });
});
