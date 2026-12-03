/**
 * 三个搜索入口共用的最近搜索词。数据很小（最多 10 条），存 localStorage；
 * 模块级 ref 保证同窗口所有 SearchBar 即时同步。
 */
import { ref } from "vue";
import { readLocalStorageValue, writeLocalStorageValue } from "@/utils/localStorage";

export const RECENT_SEARCH_KEY = "paim.search.recent.v1";
// ponytail: 上限 10 条，非法正则也会入历史；若历史变吵再做单入口前置校验
const LIMIT = 10;
const PREFIX_MERGE_MS = 5000;
const SAVE_DELAY_MS = 500;

export interface RecentSearch {
  q: string;
  regex: boolean;
  at: number;
}

function read(): RecentSearch[] {
  const raw = readLocalStorageValue(RECENT_SEARCH_KEY);
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value
      .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
      .map((item) => ({
        q: typeof item.q === "string" ? item.q.trim() : "",
        regex: item.regex === true,
        at: typeof item.at === "number" && Number.isFinite(item.at) ? item.at : 0,
      }))
      .filter((item) => item.q.length > 0)
      .slice(0, LIMIT);
  } catch {
    return [];
  }
}

export const recentSearches = ref<RecentSearch[]>(read());

let saveTimer: ReturnType<typeof setTimeout> | undefined;

export function flushRecentSearches(): void {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = undefined;
  writeLocalStorageValue(RECENT_SEARCH_KEY, JSON.stringify(recentSearches.value));
}

function save(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushRecentSearches, SAVE_DELAY_MS);
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushRecentSearches);
}

/** 连续输入 `te` → `tes` → `test` 时只保留最长词；超过 5 秒视为独立搜索。 */
export function addRecentSearch(query: string, regex: boolean): void {
  const q = query.trim();
  if (!q) return;
  const now = Date.now();
  const top = recentSearches.value[0];
  const extendsTop =
    !!top &&
    q.length > top.q.length &&
    q.startsWith(top.q) &&
    top.regex === regex &&
    now - top.at >= 0 &&
    now - top.at < PREFIX_MERGE_MS;

  if (extendsTop) {
    recentSearches.value = [{ q, regex, at: now }, ...recentSearches.value.slice(1)];
  } else {
    recentSearches.value = [
      { q, regex, at: now },
      ...recentSearches.value.filter((item) => item.q !== q),
    ].slice(0, LIMIT);
  }
  save();
}

export function removeRecentSearch(query: string): void {
  recentSearches.value = recentSearches.value.filter((item) => item.q !== query);
  save();
}

export function clearRecentSearches(): void {
  recentSearches.value = [];
  save();
}
