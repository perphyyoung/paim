/**
 * 笔记回收站：删除 → 回收站恢复 → 回到主页可继续打开。
 */
import { expect } from "@playwright/test";
import {
  createNoteViaUI,
  expectToastAndDismiss,
  gotoNotesPage,
  openNoteRow,
  test,
} from "./e2e-helpers";

test("删除笔记后可从回收站恢复", async ({ page }) => {
  await gotoNotesPage(page);
  const title = `e2e 笔记回收站 ${Date.now()}`;
  await createNoteViaUI(page, title, "待删除正文");

  await page.getByRole("button", { name: "删除笔记", exact: true }).click();
  const deleteConfirm = page.getByRole("dialog", { name: "删除笔记" });
  await expect(deleteConfirm).toBeVisible();
  await deleteConfirm.getByRole("button", { name: "确定", exact: true }).click();
  await expectToastAndDismiss(page, "已移入回收站");

  await page.getByRole("button", { name: "笔记回收站", exact: true }).click();
  const trash = page.getByRole("dialog", { name: "笔记回收站" });
  await expect(trash).toBeVisible();
  await expect(trash.getByText(title, { exact: true })).toBeVisible();

  await trash.getByTitle("恢复", { exact: true }).click();
  await expect(trash.getByText("回收站为空", { exact: true })).toBeVisible();
  await trash.getByTitle("关闭", { exact: true }).click();
  await expect(trash).toBeHidden();

  await openNoteRow(page, title);
  const preview = page.getByRole("region", { name: "Markdown 预览", exact: true });
  await expect(preview.getByText("待删除正文", { exact: true })).toBeVisible();
});
