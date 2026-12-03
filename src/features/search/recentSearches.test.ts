import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addRecentSearch,
  clearRecentSearches,
  flushRecentSearches,
  recentSearches,
  removeRecentSearch,
} from "./recentSearches";

function entries(): Array<{ q: string; regex: boolean }> {
  return recentSearches.value.map(({ q, regex }) => ({ q, regex }));
}

describe("recentSearches", () => {
  beforeEach(() => clearRecentSearches());
  afterEach(() => flushRecentSearches());

  it("新增置顶且按 query 去重", () => {
    addRecentSearch("a", false);
    addRecentSearch("b", true);
    addRecentSearch("a", true);

    expect(entries()).toEqual([
      { q: "a", regex: true },
      { q: "b", regex: true },
    ]);
  });

  it("连续前缀输入只保留最长词", () => {
    addRecentSearch("te", false);
    addRecentSearch("tes", false);
    addRecentSearch("test", false);

    expect(entries()).toEqual([{ q: "test", regex: false }]);
    expect(recentSearches.value[0].at).toBeGreaterThan(0);
  });

  it("超过 5 秒的短词是独立搜索", () => {
    addRecentSearch("test", false);
    recentSearches.value[0].at = Date.now() - 6000;
    addRecentSearch("te", false);

    expect(entries()).toEqual([
      { q: "te", regex: false },
      { q: "test", regex: false },
    ]);
  });

  it("不同正则模式不合并前缀", () => {
    addRecentSearch("te", false);
    addRecentSearch("tes", true);

    expect(entries()).toEqual([
      { q: "tes", regex: true },
      { q: "te", regex: false },
    ]);
  });

  it("最多保留 10 条", () => {
    for (let i = 0; i < 12; i++) addRecentSearch(`q${i}`, false);

    expect(recentSearches.value).toHaveLength(10);
    expect(recentSearches.value[0].q).toBe("q11");
    expect(recentSearches.value[9].q).toBe("q2");
  });

  it("支持单条删除与全部清空", () => {
    addRecentSearch("a", false);
    addRecentSearch("b", false);
    removeRecentSearch("a");
    expect(entries()).toEqual([{ q: "b", regex: false }]);

    clearRecentSearches();
    expect(entries()).toEqual([]);
  });
});
