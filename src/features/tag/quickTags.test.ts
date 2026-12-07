import { describe, expect, it } from "vitest";
import {
  addQuickTag,
  mergeQuickTag,
  normalizeQuickTags,
  quickTags,
  removeQuickTag,
  renameQuickTag,
} from "./quickTags";

describe("quickTags", () => {
  it("normalizes names", () => {
    expect(normalizeQuickTags([" a ", "", "a", 1, "b"])).toEqual(["a", "b"]);
  });

  it("adds up to 10", () => {
    quickTags.image.value = [];
    for (let i = 0; i < 11; i++) addQuickTag("image", `t${i}`);
    expect(quickTags.image.value).toHaveLength(10);
    expect(addQuickTag("image", "overflow")).toBe(false);
  });

  it("renames, merges, and removes", () => {
    quickTags.prompt.value = [];
    addQuickTag("prompt", "a");
    addQuickTag("prompt", "b");
    renameQuickTag("prompt", "a", "c");
    expect(quickTags.prompt.value).toEqual(["c", "b"]);
    mergeQuickTag("prompt", "c", "b");
    expect(quickTags.prompt.value).toEqual(["b"]);
    removeQuickTag("prompt", "b");
    expect(quickTags.prompt.value).toEqual([]);
  });
});
