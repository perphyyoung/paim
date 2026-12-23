/**
 * 分栏双向滚动同步：滚动源码 textarea 或预览任一栏，另一栏按对应内容位置跟随（所有普通行都同步）。
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { createNoteViaUI, gotoNotesPage, test } from "./e2e-helpers";

/// 某 1-based 源码行在源码滚动容器内容坐标里的顶部位置（用高亮层行 span 的真实排版几何）。
async function sourceLineTop(page: Page, line: number): Promise<number> {
  return page.evaluate((lineNumber) => {
    const ta = document.querySelector<HTMLTextAreaElement>('[aria-label="笔记内容"]')!;
    const pre = ta.parentElement!.querySelector<HTMLElement>("[data-note-source-highlight]")!;
    const span = pre.querySelector<HTMLElement>(`.note-source-line[data-line="${lineNumber}"]`);
    if (!span) return -1;
    const preRect = pre.getBoundingClientRect();
    return span.getBoundingClientRect().top - preRect.top + pre.scrollTop;
  }, line);
}

/// 预览中某 1-based 源码行对应叶子块的内容顶部位置。
async function previewBlockTop(preview: Locator, line: number): Promise<number> {
  return preview.evaluate((el, lineNumber) => {
    const leaves = Array.from(el.querySelectorAll<HTMLElement>("[data-source-line]")).filter(
      (node) => !node.querySelector("[data-source-line]"),
    );
    const block = leaves.find((node) => Number(node.dataset.sourceLine) === lineNumber);
    if (!block) return -1;
    const base = el.getBoundingClientRect();
    return block.getBoundingClientRect().top - base.top + el.scrollTop;
  }, line);
}

test("分栏滚动同步：源码与预览按内容位置双向跟随", async ({ page }) => {
  const title = `e2e 滚动同步 ${Date.now()}`;
  const content = Array.from(
    { length: 80 },
    (_, i) => `第 ${i + 1} 段正文，用于验证分栏滚动同步。`,
  ).join("\n\n");
  // 0-based 段落下标 → 1-based 源码起始行（段落之间隔一个空行）
  const lineOf = (paragraphIndex: number) => paragraphIndex * 2 + 1;

  await gotoNotesPage(page);
  await createNoteViaUI(page, title, content);
  await page.getByRole("button", { name: "分栏", exact: true }).click();

  const source = page.getByLabel("笔记内容", { exact: true });
  const preview = page.getByRole("region", { name: "Markdown 预览", exact: true });
  await expect(source).toBeVisible();
  await expect(preview).toBeVisible();

  const fromSourceLine = lineOf(40); // 第 41 段
  const toSourceLine = lineOf(10); // 第 11 段
  const fromSourceTop = await sourceLineTop(page, fromSourceLine);
  const toSourceTop = await sourceLineTop(page, toSourceLine);
  expect(fromSourceTop).toBeGreaterThan(0);
  expect(toSourceTop).toBeGreaterThan(0);

  // 1) 源码滚到第 41 段行首 → 预览跟随到对应段落块
  await source.evaluate((el, top) => {
    (el as HTMLTextAreaElement).scrollTop = top;
  }, fromSourceTop);
  await expect.poll(() => preview.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const visibleLine = await preview.evaluate((el) => {
    const base = el.getBoundingClientRect();
    const leaves = Array.from(el.querySelectorAll<HTMLElement>("[data-source-line]")).filter(
      (node) => !node.querySelector("[data-source-line]"),
    );
    const top = leaves.find((node) => {
      const rect = node.getBoundingClientRect();
      return rect.bottom > base.top + 1 && rect.top < base.bottom - 1;
    });
    return top ? Number(top.dataset.sourceLine) : -1;
  });
  expect(Math.abs(visibleLine - fromSourceLine)).toBeLessThanOrEqual(2);

  // 2) 预览滚到第 11 段块首 → 源码跟随到对应行附近
  const targetPreviewTop = await previewBlockTop(preview, toSourceLine);
  expect(targetPreviewTop).toBeGreaterThan(0);
  await preview.evaluate((el, top) => {
    el.scrollTop = top;
  }, targetPreviewTop);
  await expect
    .poll(async () => {
      const top = await source.evaluate((el) => (el as HTMLTextAreaElement).scrollTop);
      return Math.abs(top - toSourceTop) <= 4;
    })
    .toBe(true);

  // 3) 源码滚回顶部 → 预览归零
  await source.evaluate((el) => {
    (el as HTMLTextAreaElement).scrollTop = 0;
  });
  await expect.poll(() => preview.evaluate((el) => el.scrollTop)).toBe(0);
});
