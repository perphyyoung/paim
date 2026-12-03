/**
 * 笔记批量删除：批量选择后软删除到回收站；取消保留选择，确认后清空当前详情并可恢复。
 */
import { expect } from "@playwright/test";
import { createNoteViaUI, expectToastAndDismiss, gotoNotesPage, test } from "./e2e-helpers";

test("笔记批量删除到回收站", async ({ page }) => {
  const stamp = Date.now();
  const titles = [
    `e2e 批量删除保留项 ${stamp}`,
    `e2e 批量删除项一 ${stamp}`,
    `e2e 批量删除项二 ${stamp}`,
  ];

  await gotoNotesPage(page);
  for (const title of titles) {
    await createNoteViaUI(page, title, `正文 ${title}`);
  }

  const noteList = page.getByRole("complementary", { name: "笔记列表", exact: true });
  for (const title of [titles[2], titles[1]]) {
    const row = noteList.getByRole("listitem").filter({ hasText: title });
    await row.hover();
    await row.getByRole("checkbox", { name: `选择笔记 ${title}`, exact: true }).check();
  }
  await expect(page.getByText("已选择 2 项", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "删除到回收站", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "删除笔记", exact: true });
  await expect(confirm).toContainText("将选中的 2 条笔记移到笔记回收站");
  await confirm.getByRole("button", { name: "取消", exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText("已选择 2 项", { exact: true })).toBeVisible();
  await expect(noteList.getByText(titles[2], { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "删除到回收站", exact: true }).click();
  await confirm.getByRole("button", { name: "确定", exact: true }).click();
  await expectToastAndDismiss(page, "已删除 2 条笔记");
  await expect(page.getByText("已选择 2 项", { exact: true })).toHaveCount(0);
  await expect(page.getByText("选择一条笔记", { exact: true })).toBeVisible();
  await expect(noteList.getByText(titles[0], { exact: true })).toBeVisible();
  await expect(noteList.getByText(titles[1], { exact: true })).toHaveCount(0);
  await expect(noteList.getByText(titles[2], { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "笔记回收站", exact: true }).click();
  const trash = page.getByRole("dialog", { name: "笔记回收站", exact: true });
  await expect(trash.getByText(titles[1], { exact: true })).toBeVisible();
  await expect(trash.getByText(titles[2], { exact: true })).toBeVisible();
  await trash.getByRole("button", { name: "全部恢复", exact: true }).click();
  await expect(trash.getByText("回收站为空", { exact: true })).toBeVisible();
  await trash.getByTitle("关闭", { exact: true }).click();
  await expect(trash).toBeHidden();
  await expect(noteList.getByText(titles[1], { exact: true })).toBeVisible();
  await expect(noteList.getByText(titles[2], { exact: true })).toBeVisible();
});
