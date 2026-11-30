import { describe, expect, it } from "vitest";
import {
  buildImageSnippet,
  buildNoteRefBlock,
  buildPromptSnippet,
  extractNoteRefs,
  getImageGroupHeight,
  getImageOccurrences,
  IMAGE_HEIGHT,
  insertAtCursor,
  noteDisplayTitle,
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
      "\n\n[[paim:image:img_1]] [[paim:image:img_2]] [[paim:image:img_3]]\n\n",
    );
  });

  it("提示词独立成段，图像段不夹提示词", () => {
    expect(buildNoteRefBlock([image("img_1"), prompt("pmt_1"), image("img_2")])).toBe(
      "\n\n[[paim:image:img_1]]\n\n[[paim:prompt:pmt_1]]\n\n[[paim:image:img_2]]\n\n",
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
