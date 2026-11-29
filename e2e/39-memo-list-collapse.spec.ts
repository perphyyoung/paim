/**
 * 备忘录列表收起：窄栏只显示首图，标题仍供读屏与 e2e 定位；展开 / 收起状态持久化。
 */
import { expect } from "@playwright/test";
import { createMemoViaUI, gotoMemosPage, test } from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("备忘录列表可向左收起且只显示首图", async ({ page }) => {
  const title = `e2e 备忘录收起项 ${Date.now()}`;
  await gotoMemosPage(page);
  await createMemoViaUI(page, title, "收起态测试正文");

  const memoList = page.getByRole("complementary", { name: "备忘录列表", exact: true });
  const listToolbar = page.getByRole("toolbar", { name: "备忘录列表工具栏", exact: true });
  const memoSort = listToolbar.getByRole("combobox", { name: "备忘录排序", exact: true });
  const collapseButton = page.getByRole("button", { name: "收起备忘录列表", exact: true });
  const expandButton = page.getByRole("button", { name: "展开备忘录列表", exact: true });
  await expect(collapseButton).toBeVisible();
  await expect(collapseButton).toHaveAttribute("aria-expanded", "true");
  await expect(memoSort).toBeVisible();
  await expect(
    page
      .getByRole("toolbar", { name: "备忘录工具栏", exact: true })
      .getByRole("combobox", { name: "备忘录排序", exact: true }),
  ).toHaveCount(0);
  await expect(memoList.getByRole("listitem").filter({ hasText: title })).toBeVisible();

  const expandedWidth = (await memoList.boundingBox())!.width;
  await collapseButton.click();
  await expect(expandButton).toBeVisible();
  await expect(expandButton).toHaveAttribute("aria-expanded", "false");
  await expect(collapseButton).toHaveCount(0);
  await expect(memoSort).toHaveCount(0);
  const collapsedWidth = (await memoList.boundingBox())!.width;
  expect(collapsedWidth).toBeLessThan(expandedWidth);

  const row = memoList.getByRole("listitem").filter({ hasText: title });
  await expect(row.getByTitle(title, { exact: true })).toBeVisible();
  await row.getByTitle(title, { exact: true }).hover();
  await expect(row.getByTitle(title, { exact: true })).toHaveAttribute("title", title);
  await expect(row.getByText(title, { exact: true })).toBeAttached();
  await expect(row.getByText(title, { exact: true })).toHaveCSS("clip-path", "inset(50%)");
  await expect(row.getByRole("checkbox")).toHaveCount(0);
  await expect(row.getByRole("img", { name: "已收藏", exact: true })).toHaveCount(0);
  e2eLog.info("[step] 备忘录列表收起后只显示首图占位");

  await row.click();
  const detail = page.getByRole("region", { name: "备忘录详情", exact: true });
  await expect(detail.getByLabel("备忘录标题", { exact: true })).toHaveValue(title);

  await page.reload();
  await expect(expandButton).toBeVisible();
  await expandButton.click();
  await expect(collapseButton).toBeVisible();
  await expect(memoSort).toBeVisible();
  await expect(
    memoList.getByRole("listitem").filter({ hasText: title }).getByText(title, { exact: true }),
  ).toBeVisible();
  e2eLog.info("[step] 收起状态持久化，展开后恢复标题与操作入口");
});
