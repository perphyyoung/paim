/**
 * 公共实体选择器外壳：笔记引用选择器的两个页签都带统一筛选栏，
 * 提示词页签提供独立的排序选项，后续可按同一数据源继续扩展筛选。
 */
import { expect } from "@playwright/test";
import { createNoteViaUI, gotoNotesPage, test } from "./e2e-helpers";

test("实体选择器：笔记引用两个页签共用筛选栏", async ({ page }) => {
  await gotoNotesPage(page);
  await createNoteViaUI(page, `e2e 公共选择器 ${Date.now()}`, "正文");

  await page.getByRole("button", { name: "添加引用", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "选择引用", exact: true });
  const filter = picker.getByRole("group", { name: "筛选", exact: true });

  await expect(filter.getByPlaceholder("搜索文件名/备注/标签", { exact: true })).toBeVisible();
  await expect(filter.getByRole("button", { name: /所有标签/ })).toBeVisible();
  const sort = filter.getByRole("combobox", { name: "排序依据", exact: true });
  await expect(sort).toHaveValue("updatedAt");

  await picker.getByRole("button", { name: "提示词", exact: true }).click();
  await expect(filter.getByPlaceholder("搜索标题/内容/翻译/备注", { exact: true })).toBeVisible();
  const promptSort = filter.getByRole("combobox", { name: "排序依据", exact: true });
  expect(await promptSort.locator("option").allTextContents()).toEqual([
    "更新时间",
    "创建时间",
    "标题",
  ]);
  await promptSort.selectOption("title");
  await expect(promptSort).toHaveValue("title");
});
