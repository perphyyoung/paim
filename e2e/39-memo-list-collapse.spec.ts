/**
 * 备忘录列表收起：窄栏只显示首图，标题仍供读屏与 e2e 定位；展开 / 收起状态持久化。
 */
import { expect } from "@playwright/test";
import { createMemoViaUI, gotoMemosPage, invokeCommand, test } from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("备忘录列表可向左收起且只显示首图", async ({ page }) => {
  const title = `e2e 备忘录收起项 ${Date.now()}`;
  await gotoMemosPage(page);
  await createMemoViaUI(page, title, "收起态测试正文");
  for (let i = 0; i < 24; i += 1) {
    await invokeCommand(page, "create_memo", {
      title: `e2e 备忘录滚动填充 ${Date.now()}-${i}`,
      contentMd: "填充正文",
    });
  }
  await page.reload();

  const memoList = page.getByRole("complementary", { name: "备忘录列表", exact: true });
  const newMemoButton = page.getByRole("button", { name: "新建备忘录", exact: true });
  const listToolbar = page.getByRole("toolbar", { name: "备忘录列表工具栏", exact: true });
  const memoSort = listToolbar.getByRole("combobox", { name: "备忘录排序", exact: true });
  const collapseButton = page.getByRole("button", { name: "收起备忘录列表", exact: true });
  const expandButton = page.getByRole("button", { name: "展开备忘录列表", exact: true });

  async function expectNewMemoButtonCentered(): Promise<void> {
    await expect
      .poll(async () => {
        const listBox = (await memoList.boundingBox())!;
        const buttonBox = (await newMemoButton.boundingBox())!;
        return Math.abs(buttonBox.x + buttonBox.width / 2 - (listBox.x + listBox.width / 2));
      })
      .toBeLessThan(1);
  }

  await expect(newMemoButton).toBeVisible();
  await expect(newMemoButton).toHaveText("");
  await expect(newMemoButton).toHaveClass(/rounded-full/);
  await expect(newMemoButton).toHaveClass(/bg-blue-600\/80/);
  await expect(newMemoButton).toHaveAttribute("title", "新建备忘录");
  await newMemoButton.hover();
  await expectNewMemoButtonCentered();
  await expect(
    page.getByRole("toolbar", { name: "备忘录工具栏", exact: true }).getByRole("button", {
      name: "新建备忘录",
      exact: true,
    }),
  ).toHaveCount(0);
  const fabYBeforeScroll = (await newMemoButton.boundingBox())!.y;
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
  await expect(newMemoButton).toBeVisible();
  await expect(newMemoButton).toHaveText("");
  await expectNewMemoButtonCentered();
  const collapsedWidth = (await memoList.boundingBox())!.width;
  expect(collapsedWidth).toBeLessThan(expandedWidth);
  await memoList.getByRole("list").evaluate((el) => {
    el.scrollTop = 120;
  });
  await expect
    .poll(() => memoList.getByRole("list").evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);
  expect(Math.abs((await newMemoButton.boundingBox())!.y - fabYBeforeScroll)).toBeLessThan(1);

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
  await expectNewMemoButtonCentered();
  await expect(
    memoList.getByRole("listitem").filter({ hasText: title }).getByText(title, { exact: true }),
  ).toBeVisible();
  e2eLog.info("[step] 收起状态持久化，展开后恢复标题与操作入口");
});
