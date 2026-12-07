/**
 * 快捷标签：普通标签的快捷入口，只存名称，不进数据库。
 * 图像 / 提示词各最多 10 个；偏好导出时由 preferences.ts 白名单带走。
 */
import { ref, type Ref } from "vue";
import type { TagDomain } from "@/bindings";
import { readLocalStorageValue, writeLocalStorageValue } from "@/utils/localStorage";

export const QUICK_TAG_LIMIT = 10;
export const QUICK_TAG_KEYS: Record<TagDomain, string> = {
  image: "paim.quickTags.image",
  prompt: "paim.quickTags.prompt",
};

export function normalizeQuickTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const name = item.trim();
    if (!name || out.includes(name)) continue;
    out.push(name);
    if (out.length === QUICK_TAG_LIMIT) break;
  }
  return out;
}

function read(domain: TagDomain): string[] {
  const raw = readLocalStorageValue(QUICK_TAG_KEYS[domain]);
  if (!raw) return [];
  try {
    return normalizeQuickTags(JSON.parse(raw));
  } catch {
    return [];
  }
}

export const quickTags: Record<TagDomain, Ref<string[]>> = {
  image: ref(read("image")),
  prompt: ref(read("prompt")),
};

function save(domain: TagDomain): void {
  writeLocalStorageValue(QUICK_TAG_KEYS[domain], JSON.stringify(quickTags[domain].value));
}

export function addQuickTag(domain: TagDomain, name: string): boolean {
  const value = name.trim();
  if (!value || quickTags[domain].value.includes(value)) return false;
  if (quickTags[domain].value.length >= QUICK_TAG_LIMIT) return false;
  quickTags[domain].value = [...quickTags[domain].value, value];
  save(domain);
  return true;
}

export function removeQuickTag(domain: TagDomain, name: string): void {
  const value = name.trim();
  if (!value) return;
  quickTags[domain].value = quickTags[domain].value.filter((item) => item !== value);
  save(domain);
}

export function renameQuickTag(domain: TagDomain, oldName: string, newName: string): void {
  const from = oldName.trim();
  const to = newName.trim();
  if (!from || !to) return;
  const list = quickTags[domain].value;
  if (!list.includes(from)) return;
  const renamed = list.map((item) => (item === from ? to : item));
  quickTags[domain].value = normalizeQuickTags(renamed);
  save(domain);
}

export function mergeQuickTag(domain: TagDomain, source: string, target: string): void {
  renameQuickTag(domain, source, target);
}
