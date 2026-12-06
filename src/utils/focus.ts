/**
 * 焦点相关判断：区分「用户正在文本编辑」与「焦点在按钮 / 复选框等普通交互控件」。
 * 页面快捷键、详情导航共用，避免各处按 tagName 重复判断。
 */

const TEXT_INPUT_TYPES = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
  "date",
  "datetime-local",
  "month",
  "time",
  "week",
  "range",
]);

const TEXT_EDITING_ROLES = new Set(["textbox", "combobox", "searchbox", "spinbutton", "slider"]);

export function isTextEditingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  if (el.tagName === "INPUT") return TEXT_INPUT_TYPES.has((el as HTMLInputElement).type);
  if (typeof el.getAttribute === "function") {
    return TEXT_EDITING_ROLES.has(el.getAttribute("role") ?? "");
  }
  return false;
}
