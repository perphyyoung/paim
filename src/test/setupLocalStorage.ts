// Vitest setup：在每个测试文件导入前提供内存版 localStorage。
// homeCardHoverPreview 等模块在顶层读取偏好；若此时没有 storage，Node 26 访问全局
// localStorage 会触发 ExperimentalWarning。这里提前 stub，避免 import 期触碰 Node 实现。
import { vi } from "vitest";

const store = new Map<string, string>();

vi.stubGlobal("localStorage", {
  get length() {
    return store.size;
  },
  key: (index: number) => [...store.keys()][index] ?? null,
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
});
