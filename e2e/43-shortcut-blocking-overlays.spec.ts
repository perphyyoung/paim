/**
 * 阻塞浮层：详情 / 设置等打开时，主页快捷键不能穿透到后台。
 */
import { expect } from "@playwright/test";
import {
  closeDetail,
  closeSettings,
  createNoteViaUI,
  createPromptViaDialog,
  gotoNotesPage,
  gotoPromptsPage,
  openPromptDetail,
  openSettings,
  test,
} from "./e2e-helpers";

const selectedCount = (page: import("@playwright/test").Page) => page.getByText(/^已选择 \d+ 项$/);

test("提示词详情打开时 Ctrl+A 不选中后台卡片", async ({ page }) => {
  const stamp = Date.now();
  await gotoPromptsPage(page);
  for (let i = 0; i < 3; i += 1) {
    await createPromptViaDialog(page, `e2e 浮层守卫提示词 ${stamp}-${i}`);
  }

  const detail = await openPromptDetail(page, `e2e 浮层守卫提示词 ${stamp}-0`);
  await page.keyboard.press("Control+A");
  await expect(selectedCount(page)).toHaveCount(0);

  await closeDetail(detail);
  await page.keyboard.press("Control+A");
  await expect(page.getByText("已选择 3 项", { exact: true })).toBeVisible();
});

test("设置面板打开时 Ctrl+A 不选中后台笔记", async ({ page }) => {
  const stamp = Date.now();
  await gotoNotesPage(page);
  for (let i = 0; i < 3; i += 1) {
    await createNoteViaUI(page, `e2e 浮层守卫笔记 ${stamp}-${i}`, "正文");
  }

  await openSettings(page);
  await page.keyboard.press("Control+A");
  await expect(selectedCount(page)).toHaveCount(0);

  await closeSettings(page);
  await page.keyboard.press("Control+A");
  await expect(page.getByText("已选择 3 项", { exact: true })).toBeVisible();
});
