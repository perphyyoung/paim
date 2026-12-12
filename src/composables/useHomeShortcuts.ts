import { onActivated, onDeactivated, type Ref } from "vue";
import { shortcutOverlayGuard } from "@/utils/overlay";
import { isTextEditingTarget } from "@/utils/focus";

/**
 * 页面局部快捷键（提示词/图像主页）：
 * - Ctrl/Cmd+F 聚焦搜索
 * - F5 整页刷新（与侧栏中部「刷新缓存」同逻辑）
 * - Ctrl+T 折叠/展开标签筛选区
 * - Ctrl+A 全选（焦点在输入框时放行原生文本全选）
 * 主页切换 Ctrl+P/I/N 由 App.vue 全局注册。
 * KeepAlive 页面：激活期间监听、停用时移除（防止残留幽灵触发）。
 */
export function useHomeShortcuts(opts: {
  searchInput: Ref<HTMLInputElement | null>;
  tagFilter: Ref<{ toggleFilter: () => void } | null>;
  onSelectAll: () => void;
}) {
  function onSearchKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyF") {
      if (shortcutOverlayGuard(e) !== "run") return;
      e.preventDefault();
      opts.searchInput.value?.focus();
    }
  }

  function onShortcutKeydown(e: KeyboardEvent) {
    const pageShortcut =
      e.key === "F5" || ((e.ctrlKey || e.metaKey) && ["KeyT", "KeyA"].includes(e.code));
    if (!pageShortcut) return;
    if (shortcutOverlayGuard(e) !== "run") return;

    if (e.key === "F5") {
      e.preventDefault();
      window.location.reload();
    } else if (e.ctrlKey || e.metaKey) {
      if (e.code === "KeyT") {
        e.preventDefault();
        opts.tagFilter.value?.toggleFilter();
      } else if (e.code === "KeyA") {
        if (isTextEditingTarget(e.target)) return;
        e.preventDefault();
        opts.onSelectAll();
      }
    }
  }

  onActivated(() => {
    document.addEventListener("keydown", onSearchKeydown);
    document.addEventListener("keydown", onShortcutKeydown);
  });
  onDeactivated(() => {
    document.removeEventListener("keydown", onSearchKeydown);
    document.removeEventListener("keydown", onShortcutKeydown);
  });
}
