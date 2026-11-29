/**
 * 备忘录回收站：删除 → 回收站恢复 → 回到主页可继续打开。
 */
import { expect } from "@playwright/test";
import {
  createMemoViaUI,
  expectToastAndDismiss,
  gotoMemosPage,
  openMemoRow,
  test,
} from "./e2e-helpers";

test("删除备忘录后可从回收站恢复", async ({ page }) => {
  await gotoMemosPage(page);
  const title = `e2e 备忘录回收站 ${Date.now()}`;
  await createMemoViaUI(page, title, "待删除正文");

  await page.getByRole("button", { name: "删除备忘录", exact: true }).click();
  const deleteConfirm = page.getByRole("dialog", { name: "删除备忘录" });
  await expect(deleteConfirm).toBeVisible();
  await deleteConfirm.getByRole("button", { name: "确定", exact: true }).click();
  await expectToastAndDismiss(page, "已移入回收站");

  await page.getByRole("button", { name: "备忘录回收站", exact: true }).click();
  const trash = page.getByRole("dialog", { name: "备忘录回收站" });
  await expect(trash).toBeVisible();
  await expect(trash.getByText(title, { exact: true })).toBeVisible();

  await trash.getByTitle("恢复", { exact: true }).click();
  await expect(trash.getByText("回收站为空", { exact: true })).toBeVisible();
  await trash.getByTitle("关闭", { exact: true }).click();
  await expect(trash).toBeHidden();

  await openMemoRow(page, title);
  const detail = page.getByRole("region", { name: "备忘录详情", exact: true });
  await expect(detail.getByText("待删除正文", { exact: true })).toBeVisible();
});
