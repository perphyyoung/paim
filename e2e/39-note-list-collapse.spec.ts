/**
 * 笔记列表收起：窄栏只显示首图，标题仍供读屏与 e2e 定位；展开 / 收起状态持久化。
 */
import { expect } from "@playwright/test";
import { createNoteViaUI, gotoNotesPage, invokeCommand, test } from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("笔记列表可向左收起且只显示首图", async ({ page }) => {
  const title = `e2e 笔记收起项 ${Date.now()}`;
  await gotoNotesPage(page);
  await createNoteViaUI(page, title, "收起态测试正文");
  for (let i = 0; i < 24; i += 1) {
    await invokeCommand(page, "create_note", {
      title: `e2e 笔记滚动填充 ${Date.now()}-${i}`,
      contentMd: "填充正文",
    });
  }
  await page.reload();

  const noteList = page.getByRole("complementary", { name: "笔记列表", exact: true });
  const newNoteButton = page.getByRole("button", { name: "新建笔记", exact: true });
  const listToolbar = page.getByRole("toolbar", { name: "笔记列表工具栏", exact: true });
  const noteSort = listToolbar.getByRole("combobox", { name: "笔记排序", exact: true });
  const collapseButton = page.getByRole("button", { name: "收起笔记列表", exact: true });
  const expandButton = page.getByRole("button", { name: "展开笔记列表", exact: true });

  async function expectNewNoteButtonCentered(): Promise<void> {
    await expect
      .poll(async () => {
        const listBox = (await noteList.boundingBox())!;
        const buttonBox = (await newNoteButton.boundingBox())!;
        return Math.abs(buttonBox.x + buttonBox.width / 2 - (listBox.x + listBox.width / 2));
      })
      .toBeLessThan(1);
  }

  await expect(newNoteButton).toBeVisible();
  await expect(newNoteButton).toHaveText("");
  await expect(newNoteButton).toHaveClass(/rounded-full/);
  await expect(newNoteButton).toHaveClass(/bg-blue-600\/80/);
  await expect(newNoteButton).toHaveAttribute("title", "新建笔记");
  await newNoteButton.hover();
  await expectNewNoteButtonCentered();
  await expect(
    page.getByRole("toolbar", { name: "笔记工具栏", exact: true }).getByRole("button", {
      name: "新建笔记",
      exact: true,
    }),
  ).toHaveCount(0);
  const fabYBeforeScroll = (await newNoteButton.boundingBox())!.y;
  await expect(collapseButton).toBeVisible();
  await expect(collapseButton).toHaveAttribute("aria-expanded", "true");
  await expect(noteSort).toBeVisible();
  await expect(
    page
      .getByRole("toolbar", { name: "笔记工具栏", exact: true })
      .getByRole("combobox", { name: "笔记排序", exact: true }),
  ).toHaveCount(0);
  await expect(noteList.getByRole("listitem").filter({ hasText: title })).toBeVisible();

  const expandedWidth = (await noteList.boundingBox())!.width;
  await collapseButton.click();
  await expect(expandButton).toBeVisible();
  await expect(expandButton).toHaveAttribute("aria-expanded", "false");
  await expect(collapseButton).toHaveCount(0);
  await expect(noteSort).toHaveCount(0);
  await expect(newNoteButton).toBeVisible();
  await expect(newNoteButton).toHaveText("");
  await expectNewNoteButtonCentered();
  const collapsedWidth = (await noteList.boundingBox())!.width;
  expect(collapsedWidth).toBeLessThan(expandedWidth);
  await noteList.getByRole("list").evaluate((el) => {
    el.scrollTop = 120;
  });
  await expect
    .poll(() => noteList.getByRole("list").evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);
  expect(Math.abs((await newNoteButton.boundingBox())!.y - fabYBeforeScroll)).toBeLessThan(1);

  const row = noteList.getByRole("listitem").filter({ hasText: title });
  await expect(row.getByTitle(title, { exact: true })).toBeVisible();
  await row.getByTitle(title, { exact: true }).hover();
  await expect(row.getByTitle(title, { exact: true })).toHaveAttribute("title", title);
  await expect(row.getByText(title, { exact: true })).toBeAttached();
  await expect(row.getByText(title, { exact: true })).toHaveCSS("clip-path", "inset(50%)");
  await expect(row.getByRole("checkbox")).toHaveCount(0);
  await expect(row.getByRole("img", { name: "已收藏", exact: true })).toHaveCount(0);
  e2eLog.info("[step] 笔记列表收起后只显示首图占位");

  await row.click();
  const detail = page.getByRole("region", { name: "笔记详情", exact: true });
  await expect(detail.getByLabel("笔记标题", { exact: true })).toHaveValue(title);

  await page.reload();
  await expect(expandButton).toBeVisible();
  await expandButton.click();
  await expect(collapseButton).toBeVisible();
  await expect(noteSort).toBeVisible();
  await expectNewNoteButtonCentered();
  await expect(
    noteList.getByRole("listitem").filter({ hasText: title }).getByText(title, { exact: true }),
  ).toBeVisible();
  e2eLog.info("[step] 收起状态持久化，展开后恢复标题与操作入口");
});
