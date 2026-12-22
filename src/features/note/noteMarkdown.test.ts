import { describe, expect, it } from "vitest";
import {
  buildImageSnippet,
  buildNoteRefBlock,
  buildPromptSnippet,
  countNoteRefDups,
  extractNoteRefs,
  findNoteRefAtOffset,
  getImageGroupHeight,
  getImageOccurrences,
  IMAGE_HEIGHT,
  insertAtCursor,
  insertNoteRefBlockAtCursor,
  matchMalformedNoteRef,
  noteDisplayTitle,
  reorderNoteRefs,
  scanNoteRef,
  setImageGroupHeight,
  type NotePickerItem,
} from "./noteMarkdown";

describe("extractNoteRefs", () => {
  it("按首次出现顺序去重，区分图像与提示词", () => {
    const refs = extractNoteRefs(
      "[[paim:image:img_1]] [[paim:prompt:pmt_1]] [[paim:image:img_1]] [[paim:image:img_2]]",
    );
    expect(refs.imageIds).toEqual(["img_1", "img_2"]);
    expect(refs.promptIds).toEqual(["pmt_1"]);
  });

  it("忽略非占位符链接", () => {
    expect(extractNoteRefs("[x](https://example.com)")).toEqual({
      imageIds: [],
      promptIds: [],
    });
  });

  it("旧 Markdown 形式不再识别", () => {
    expect(extractNoteRefs("![a](paim-img:img_1) [p](paim-prompt:pmt_1)")).toEqual({
      imageIds: [],
      promptIds: [],
    });
  });
});

describe("countNoteRefDups", () => {
  it("单次引用不重复，序位从 1 起", () => {
    const dups = countNoteRefDups("[[paim:image:img_1]] [[paim:prompt:pmt_1]]");
    expect(Array.from(dups.values())).toEqual([
      { ordinal: 1, total: 1 },
      { ordinal: 1, total: 1 },
    ]);
  });

  it("同 id 按出现顺序编号，含总次数", () => {
    const dups = countNoteRefDups(
      "[[paim:image:img_1]] [[paim:prompt:pmt_1]] [[paim:image:img_1]]",
    );
    expect(Array.from(dups.values())).toEqual([
      { ordinal: 1, total: 2 },
      { ordinal: 1, total: 1 },
      { ordinal: 2, total: 2 },
    ]);
  });

  it("图像与提示词同 id 不混淆", () => {
    const dups = countNoteRefDups("[[paim:image:same]] [[paim:prompt:same]]");
    expect(Array.from(dups.values())).toEqual([
      { ordinal: 1, total: 1 },
      { ordinal: 1, total: 1 },
    ]);
  });
});

describe("builder", () => {
  it("图像与提示词使用同形占位符", () => {
    expect(buildImageSnippet("img_1")).toBe("[[paim:image:img_1]]");
    expect(buildPromptSnippet("pmt_1")).toBe("[[paim:prompt:pmt_1]]");
  });
});

describe("buildNoteRefBlock", () => {
  const image = (id: string): NotePickerItem => ({ kind: "image", id });
  const prompt = (id: string): NotePickerItem => ({ kind: "prompt", id });

  it("连续图像放同一段并用空格分隔", () => {
    expect(buildNoteRefBlock([image("img_1"), image("img_2"), image("img_3")])).toBe(
      "[[paim:image:img_1]] [[paim:image:img_2]] [[paim:image:img_3]]",
    );
  });

  it("提示词独立成段，图像段不夹提示词", () => {
    expect(buildNoteRefBlock([image("img_1"), prompt("pmt_1"), image("img_2")])).toBe(
      "[[paim:image:img_1]]\n\n[[paim:prompt:pmt_1]]\n\n[[paim:image:img_2]]",
    );
  });

  it("空数组返回空块", () => {
    expect(buildNoteRefBlock([])).toBe("");
  });
});

describe("image height", () => {
  const content = "A [[paim:image:img_1]] [[paim:image:img_2]]\n\n[[paim:image:img_3]]";

  it("解析高度参数但提取引用 id 时忽略", () => {
    const parameterized = "[[paim:image:img_1?h=240]] [[paim:prompt:pmt_1]]";
    expect(extractNoteRefs(parameterized)).toEqual({
      imageIds: ["img_1"],
      promptIds: ["pmt_1"],
    });
    expect(getImageOccurrences(parameterized)[0].height).toBe(240);
  });

  it("空格分隔的连续图像属于同一行", () => {
    const occurrences = getImageOccurrences(content);
    expect(occurrences.map((item) => item.run)).toEqual(["img-run-0", "img-run-0", "img-run-1"]);
  });

  it("调整一行时同行图像一起写入高度", () => {
    const updated = setImageGroupHeight(content, 0, 240);
    expect(updated).toBe(
      "A [[paim:image:img_1?h=240]] [[paim:image:img_2?h=240]]\n\n[[paim:image:img_3]]",
    );
    expect(getImageGroupHeight(updated, 1)).toBe(240);
    expect(getImageGroupHeight(updated, 2)).toBeNull();
  });

  it("重置只移除该行高度参数", () => {
    const updated = setImageGroupHeight(content, 0, 240);
    expect(setImageGroupHeight(updated, 1, null)).toBe(content);
  });

  it("高度裁剪到允许范围并吸附步长", () => {
    expect(getImageOccurrences("[[paim:image:img_1?h=9999]]")[0].height).toBe(IMAGE_HEIGHT.max);
    expect(getImageOccurrences("[[paim:image:img_1?h=1]]")[0].height).toBe(IMAGE_HEIGHT.min);
  });
});

describe("insertAtCursor", () => {
  it("在光标处插入并返回新光标", () => {
    const result = insertAtCursor("abcd", "XY", 2);
    expect(result.text).toBe("abXYcd");
    expect(result.caret).toBe(4);
  });

  it("有选区时替换选区", () => {
    const result = insertAtCursor("abcd", "XY", 1, 3);
    expect(result.text).toBe("aXYd");
    expect(result.caret).toBe(3);
  });

  it("越界位置夹到文本范围", () => {
    expect(insertAtCursor("abc", "X", 99).text).toBe("abcX");
  });
});

describe("insertNoteRefBlockAtCursor", () => {
  const block = "[[paim:image:img_1]]";

  it("空笔记插入后没有首尾空行", () => {
    expect(insertNoteRefBlockAtCursor("", block, 0)).toEqual({
      text: block,
      caret: block.length,
    });
  });

  it("正文末尾插入时只留一个空行", () => {
    expect(insertNoteRefBlockAtCursor("正文", block, 2).text).toBe(`正文\n\n${block}`);
  });

  it("正文开头插入时只留一个空行", () => {
    expect(insertNoteRefBlockAtCursor("正文", block, 0).text).toBe(`${block}\n\n正文`);
  });

  it("正文中插入时前后各留一个空行", () => {
    expect(insertNoteRefBlockAtCursor("前后", block, 1).text).toBe(`前\n\n${block}\n\n后`);
  });

  it("已有连续空行时归一化，不产生三连换行", () => {
    expect(insertNoteRefBlockAtCursor("前\n\n\n\n后", block, 3).text).toBe(`前\n\n${block}\n\n后`);
  });

  it("选区替换后也按上下文归一化", () => {
    expect(insertNoteRefBlockAtCursor("前\n\n旧引用\n\n后", block, 3, 7).text).toBe(
      `前\n\n${block}\n\n后`,
    );
  });
});

describe("matchMalformedNoteRef", () => {
  it("收编缺一个中括号的引用", () => {
    expect(matchMalformedNoteRef("A [[paim:image:i1] B", 2)).toBe("[[paim:image:i1]");
  });

  it("错误 kind 不识别，非法 id / 高度仍收编", () => {
    expect(matchMalformedNoteRef("[[paim:bad:i1]]", 0)).toBeNull();
    expect(matchMalformedNoteRef("[[paim:image:i-1]]", 0)).toBe("[[paim:image:i-1]]");
    expect(matchMalformedNoteRef("[[paim:image:i1?h=x]]", 0)).toBe("[[paim:image:i1?h=x]]");
  });

  it("坏引用后接合法引用时不误判", () => {
    expect(matchMalformedNoteRef("[[paim:image:bad] [[paim:image:good]]", 0)).toBe(
      "[[paim:image:bad]",
    );
  });

  it("合法引用与非 paim 前缀不收编", () => {
    expect(matchMalformedNoteRef("[[paim:image:i1]]", 0)).toBeNull();
    expect(matchMalformedNoteRef("[[other:x]]", 0)).toBeNull();
  });
});

describe("scanNoteRef", () => {
  it("只识别 paim:image / paim:prompt", () => {
    expect(scanNoteRef("[[paim:image:i1]]", 0)?.status).toBe("valid");
    expect(scanNoteRef("[[paim:prompt:p1]]", 0)?.status).toBe("valid");
    expect(scanNoteRef("[[paim:other:i1]]", 0)).toBeNull();
    expect(scanNoteRef("[[paimimage:i1]]", 0)).toBeNull();
  });

  it("中括号异常给出具体原因", () => {
    expect(scanNoteRef("[paim:image:i1]]", 0)?.reason).toBe("bad-open-bracket");
    expect(scanNoteRef("paim:prompt:p1]", 0)?.reason).toBe("bad-open-bracket");
    expect(scanNoteRef("[[paim:image:i1]", 0)?.reason).toBe("bad-close-bracket");
  });

  it("id 与高度异常保留原因", () => {
    expect(scanNoteRef("[[paim:image:i-1]]", 0)?.reason).toBe("bad-id");
    expect(scanNoteRef("[[paim:image:i1?h=x]]", 0)?.reason).toBe("bad-height");
  });
});

describe("reorderNoteRefs", () => {
  it("固定正文与空行，仅移动引用片段", () => {
    const content = "A [[paim:image:img_1]]\n\nB [[paim:prompt:pmt_1]]\n\nC";
    expect(reorderNoteRefs(content, 0, 1)).toBe(
      "A [[paim:prompt:pmt_1]]\n\nB [[paim:image:img_1]]\n\nC",
    );
  });

  it("图像高度参数跟着图像一起移动", () => {
    const content = "[[paim:image:img_1?h=240]]\n\n[[paim:prompt:pmt_1]]";
    expect(reorderNoteRefs(content, 0, 1)).toBe(
      "[[paim:prompt:pmt_1]]\n\n[[paim:image:img_1?h=240]]",
    );
  });

  it("重复 id 按 occurrence 精确移动", () => {
    const content = "[[paim:image:img_1]]\n\n[[paim:image:img_1?h=240]]\n\n[[paim:prompt:pmt_1]]";
    expect(reorderNoteRefs(content, 0, 2)).toBe(
      "[[paim:image:img_1?h=240]]\n\n[[paim:prompt:pmt_1]]\n\n[[paim:image:img_1]]",
    );
  });

  it("不产生三连换行", () => {
    const content = "A\n\n[[paim:image:img_1]]\n\n[[paim:prompt:pmt_1]]\n\nB";
    const reordered = reorderNoteRefs(content, 1, 0);
    expect(reordered).not.toContain("\n\n\n");
  });

  it("越界与原地排序返回原文", () => {
    const content = "[[paim:image:img_1]] [[paim:prompt:pmt_1]]";
    expect(reorderNoteRefs(content, 0, 0)).toBe(content);
    expect(reorderNoteRefs(content, 0, 9)).toBe(content);
    expect(reorderNoteRefs(content, -1, 1)).toBe(content);
  });
});

describe("noteDisplayTitle", () => {
  it("标题优先", () => {
    expect(noteDisplayTitle({ title: "标题", plain_text: "正文" })).toBe("标题");
  });

  it("无标题时回退正文首行并截断", () => {
    const text = "第一行内容" + "x".repeat(80);
    expect(noteDisplayTitle({ title: "", plain_text: text })).toHaveLength(61);
  });

  it("提示词卡片无 plain_text 时用 content", () => {
    expect(noteDisplayTitle({ title: "", content: "提示词内容" })).toBe("提示词内容");
  });

  it("全空返回无标题", () => {
    expect(noteDisplayTitle({ title: "", plain_text: "" })).toBe("无标题");
  });
});

describe("findNoteRefAtOffset", () => {
  const content = "开头 [[paim:image:i1]] 中 [[paim:prompt:p1]] 尾";

  it("命中引用区间内与首尾边界", () => {
    const image = findNoteRefAtOffset(content, content.indexOf("[[paim:image:i1]]"));
    expect(image?.index).toBe(0);
    expect(image?.kind).toBe("image");
    const promptEnd = content.indexOf("[[paim:prompt:p1]]") + "[[paim:prompt:p1]]".length;
    expect(findNoteRefAtOffset(content, promptEnd)?.index).toBe(1);
  });

  it("非引用文本与坏引用返回 null", () => {
    expect(findNoteRefAtOffset(content, 0)).toBeNull();
    expect(findNoteRefAtOffset("[[paim:image:bad] tail", 3)).toBeNull();
  });

  it("重复引用按 occurrence 区分", () => {
    const dup = "[[paim:image:i1]] x [[paim:image:i1]]";
    expect(findNoteRefAtOffset(dup, dup.indexOf("[[paim:image:i1]]", 1) + 1)?.index).toBe(1);
  });
});
