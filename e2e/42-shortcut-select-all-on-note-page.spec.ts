/**
 * 笔记列表 Ctrl+A：列表内全选当前筛选结果；文本输入框内保留原生文本全选。
 */
import { expect } from "@playwright/test";
import { createNoteViaUI, gotoNotesPage, test } from "./e2e-helpers";

function selectionState(el: HTMLElement | SVGElement) {
  const field = el as HTMLInputElement | HTMLTextAreaElement;
  return {
    start: field.selectionStart,
    end: field.selectionEnd,
    length: field.value.length,
  };
}

test("笔记主页 Ctrl+A 按焦点上下文全选", async ({ page }) => {
  const stamp = Date.now();
  const titles = [`e2e 全选笔记一 ${stamp}`, `e2e 全选笔记二 ${stamp}`, `e2e 全选笔记三 ${stamp}`];

  await gotoNotesPage(page);
  for (const title of titles) {
    await createNoteViaUI(page, title, `正文 ${title}`);
  }

  const noteList = page.getByRole("complementary", { name: "笔记列表", exact: true });
  const rows = titles.map((title) => noteList.getByRole("listitem").filter({ hasText: title }));
  await page.reload();
  await expect(noteList.getByRole("listitem")).toHaveCount(3);
  await page.keyboard.press("Control+A");
  await expect(page.getByText("已选择 3 项", { exact: true })).toBeVisible();
  for (let i = 0; i < titles.length; i += 1) {
    await expect(
      rows[i].getByRole("checkbox", { name: `选择笔记 ${titles[i]}`, exact: true }),
    ).toBeChecked();
  }

  await page.keyboard.press("Control+A");
  await expect(page.getByText("已选择 3 项", { exact: true })).toBeVisible();

  const preview = page.getByRole("region", { name: "Markdown 预览", exact: true });
  await preview.focus();
  await page.keyboard.press("Control+A");
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString() ?? ""))
    .toContain("正文");
  await expect(page.getByText("已选择 3 项", { exact: true })).toBeVisible();

  const titleInput = page.getByLabel("笔记标题", { exact: true });
  const titleValue = await titleInput.inputValue();
  await titleInput.focus();
  await page.keyboard.press("Control+A");
  await expect
    .poll(() => titleInput.evaluate(selectionState))
    .toEqual({ start: 0, end: titleValue.length, length: titleValue.length });
  await expect(page.getByText("已选择 3 项", { exact: true })).toBeVisible();

  const editor = page.getByLabel("笔记内容", { exact: true });
  const editorValue = await editor.inputValue();
  await editor.focus();
  await page.keyboard.press("Control+A");
  await expect
    .poll(() => editor.evaluate(selectionState))
    .toEqual({ start: 0, end: editorValue.length, length: editorValue.length });
  await expect(page.getByText("已选择 3 项", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "搜索笔记标题或正文", exact: true }).click();
  const searchPanel = page.getByRole("dialog", { name: "笔记搜索", exact: true });
  await expect(searchPanel).toBeVisible();
  const search = searchPanel.getByLabel("搜索笔记", { exact: true });
  await search.fill("全选笔记");
  await search.focus();
  await page.keyboard.press("Control+A");
  await expect
    .poll(() => search.evaluate(selectionState))
    .toEqual({ start: 0, end: "全选笔记".length, length: "全选笔记".length });
  await expect(page.getByText("已选择 3 项", { exact: true })).toBeVisible();
});
