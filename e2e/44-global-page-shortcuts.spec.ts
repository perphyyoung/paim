/**
 * 主页切换快捷键：Ctrl+P / Ctrl+I / Ctrl+N 应用内全局有效，输入框焦点也生效；
 * 导航键可穿透浮层并关闭浮层，离开笔记页前先保存草稿。
 */
import { expect } from "@playwright/test";
import {
  createNoteViaUI,
  createPromptViaDialog,
  expectToastAndDismiss,
  gotoNotesPage,
  gotoPromptsPage,
  openPromptDetail,
  openSettings,
  test,
} from "./e2e-helpers";

const atPromptPage = /#\/prompts$/;
const atImagePage = /#\/images$/;
const atNotePage = /#\/notes$/;

test("Ctrl+P / Ctrl+I / Ctrl+N 跨主页全局切换", async ({ page }) => {
  await gotoNotesPage(page);
  await expect(page.getByRole("complementary", { name: "笔记列表", exact: true })).toBeVisible();
  await page.keyboard.press("Control+P");
  await expect(page).toHaveURL(atPromptPage);
  await page.keyboard.press("Control+I");
  await expect(page).toHaveURL(atImagePage);
  await page.keyboard.press("Control+N");
  await expect(page).toHaveURL(atNotePage);
});

test("焦点在笔记标题时切页，离开前保存草稿", async ({ page }) => {
  const stamp = Date.now();
  const title = `e2e 全局快捷键草稿 ${stamp}`;
  const updatedTitle = `${title} 已修改`;

  await gotoNotesPage(page);
  await createNoteViaUI(page, title, "正文");
  const titleInput = page.getByLabel("笔记标题", { exact: true });
  await titleInput.fill(updatedTitle);
  await page.keyboard.press("Control+P");
  await expect(page).toHaveURL(atPromptPage);

  await page.keyboard.press("Control+N");
  await expect(page).toHaveURL(atNotePage);
  await expect(page.getByLabel("笔记标题", { exact: true })).toHaveValue(updatedTitle);
});

test("设置面板打开时 Ctrl+P 切页并关闭设置", async ({ page }) => {
  await gotoNotesPage(page);
  await openSettings(page);
  await page.keyboard.press("Control+P");
  await expect(page).toHaveURL(atPromptPage);
  await expect(page.getByRole("dialog", { name: "设置", exact: true })).toBeHidden();

  await page.keyboard.press("Control+N");
  await expect(page).toHaveURL(atNotePage);
});

test("删除确认框打开时 Ctrl+P 暂停导航", async ({ page }) => {
  await gotoNotesPage(page);
  await createNoteViaUI(page, `e2e 导航确认框 ${Date.now()}`, "正文");
  await page.getByRole("button", { name: "删除笔记", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "删除笔记", exact: true });
  await expect(confirm).toBeVisible();

  await page.keyboard.press("Control+P");
  await page.keyboard.press("Control+I");
  await expect(page).toHaveURL(atNotePage);
  await expect(confirm).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "请先完成或关闭当前弹窗" })).toHaveCount(
    1,
  );
  await expectToastAndDismiss(page, "请先完成或关闭当前弹窗");
  await confirm.getByRole("button", { name: "取消", exact: true }).click();
});

test("提示词详情打开时 Ctrl+I 切页并关闭详情", async ({ page }) => {
  const content = `e2e 导航穿透详情 ${Date.now()}`;
  await gotoPromptsPage(page);
  await createPromptViaDialog(page, content);
  const detail = await openPromptDetail(page, content);
  await page.keyboard.press("Control+I");
  await expect(page).toHaveURL(atImagePage);
  await expect(detail).toBeHidden();
});
