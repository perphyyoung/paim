/**
 * 页面快捷键的浮层守卫。
 *
 * 自定义 dialog 只声明 aria-modal 并不会让背景 inert；页面级 Ctrl+A 等快捷键
 * 必须显式检查当前是否有可见阻塞浮层，避免作用于后台主页。
 */
import { isTextEditingTarget } from "./focus";

const OVERLAY_SELECTOR = [
  '[aria-modal="true"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  "[data-shortcut-blocker]",
].join(",");

function isVisible(el: HTMLElement): boolean {
  if (!el.getClientRects().length) return false;
  if (typeof getComputedStyle !== "function") return true;
  const style = getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden";
}

function visibleOverlays(): HTMLElement[] {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") {
    return [];
  }
  return Array.from(document.querySelectorAll<HTMLElement>(OVERLAY_SELECTOR)).filter(isVisible);
}

export function hasBlockingOverlay(): boolean {
  return visibleOverlays().length > 0;
}

/** 导航快捷键可收起的浮层（详情 / 设置 / 统计 / 帮助）带 data-navigation-dismiss。 */
export function hasNavigationBlockingOverlay(): boolean {
  return visibleOverlays().some((el) => !el.hasAttribute("data-navigation-dismiss"));
}

export type ShortcutGuardResult = "run" | "native" | "stop";

export function shortcutOverlayGuard(e: KeyboardEvent): ShortcutGuardResult {
  if (!hasBlockingOverlay()) return "run";
  // 浮层内文本输入框保留原生 Ctrl+A；其他位置不能穿透到后台页。
  if (e.code === "KeyA" && isTextEditingTarget(e.target)) return "native";
  e.preventDefault();
  return "stop";
}
