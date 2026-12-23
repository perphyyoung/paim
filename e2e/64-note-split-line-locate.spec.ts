/**
 * 分栏任意行点击定位：源码点任意行 → 预览对应块高亮；预览点任意块 → 源码对应行高亮。
 */
import { expect, type Page } from "@playwright/test";
import { createNoteViaUI, gotoNotesPage, test } from "./e2e-helpers";

/// 把源码 textarea 滚到指定行居中，并返回该行行内点击坐标（元素内坐标）。
async function scrollSourceLineIntoView(
  page: Page,
  line: number,
): Promise<{ x: number; y: number }> {
  return page.evaluate((lineNumber) => {
    const ta = document.querySelector<HTMLTextAreaElement>('[aria-label="笔记内容"]')!;
    const pre = ta.parentElement!.querySelector<HTMLElement>("[data-note-source-highlight]")!;
    const span = pre.querySelector<HTMLElement>(`.note-source-line[data-line="${lineNumber}"]`);
    if (!span) return { x: -1, y: -1 };
    const preRect = pre.getBoundingClientRect();
    const contentTop = span.getBoundingClientRect().top - preRect.top + pre.scrollTop;
    const cs = getComputedStyle(ta);
    const lineHeight = parseFloat(cs.lineHeight);
    ta.scrollTop = Math.max(0, contentTop - ta.clientHeight / 2);
    return {
      x: parseFloat(cs.paddingLeft) + 6,
      y: contentTop - ta.scrollTop + lineHeight / 2,
    };
  }, line);
}

test("分栏点击任意行/块：另一栏对应位置高亮定位", async ({ page }) => {
  const title = `e2e 行定位 ${Date.now()}`;
  const content = [
    "# 标题行",
    ...Array.from({ length: 80 }, (_, i) => `第 ${i + 1} 段正文，用于验证任意行点击定位。`),
  ].join("\n\n");
  // 1-based 行号：标题=1，第 1 段=3，此后每段间隔一个空行
  const paragraphLine = (oneBasedIndex: number) => 3 + (oneBasedIndex - 1) * 2;

  await gotoNotesPage(page);
  await createNoteViaUI(page, title, content);
  await page.getByRole("button", { name: "分栏", exact: true }).click();

  const source = page.getByLabel("笔记内容", { exact: true });
  const preview = page.getByRole("region", { name: "Markdown 预览", exact: true });
  await expect(source).toBeVisible();
  await expect(preview).toBeVisible();

  // 1) 点击源码第 41 段（源码行 83）→ 预览对应段落块描边定位
  const sourceLine = paragraphLine(41);
  const point = await scrollSourceLineIntoView(page, sourceLine);
  expect(point.y).toBeGreaterThan(0);
  await source.click({ position: point });
  const targetBlock = preview.locator(`[data-source-line="${sourceLine}"]`);
  await expect(targetBlock).toHaveClass(/is-preview-located/);
  await expect(page.getByRole("status").filter({ hasText: "已在预览中定位" })).toContainText(
    `第 ${sourceLine} 行`,
  );
  const blockVisible = await targetBlock.evaluate((el) => {
    const previewEl = el.closest("[data-note-preview]")!;
    const rect = el.getBoundingClientRect();
    const host = previewEl.getBoundingClientRect();
    return rect.top >= host.top - 1 && rect.bottom <= host.bottom + 1;
  });
  expect(blockVisible).toBe(true);

  // 2) 点击预览第 61 段块 → 源码对应行（源码行 123）高亮并滚到可见
  const targetLine = paragraphLine(61);
  const targetPreview = preview.locator(`[data-source-line="${targetLine}"]`);
  await targetPreview.scrollIntoViewIfNeeded();
  await targetPreview.click();
  const sourceHighlight = page.locator(
    `[data-note-source-highlight] .note-source-line[data-line="${targetLine}"]`,
  );
  await expect(sourceHighlight).toHaveClass(/is-source-line-located/);
  await expect(page.getByRole("status").filter({ hasText: "已在源码中定位" })).toContainText(
    `第 ${targetLine} 行`,
  );
  const lineVisible = await page.evaluate((lineNumber) => {
    const ta = document.querySelector<HTMLTextAreaElement>('[aria-label="笔记内容"]')!;
    const span = document.querySelector<HTMLElement>(
      `[data-note-source-highlight] .note-source-line[data-line="${lineNumber}"]`,
    )!;
    const rect = span.getBoundingClientRect();
    const host = ta.getBoundingClientRect();
    return rect.top >= host.top - 1 && rect.bottom <= host.bottom + 1;
  }, targetLine);
  expect(lineVisible).toBe(true);
});
