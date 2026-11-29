/**
 * 备忘录编辑视图：默认分栏，用户切换状态按备忘录写入 SQLite，刷新与切换条目后保持。
 */
import { expect } from "@playwright/test";
import { createMemoViaUI, gotoMemosPage, invokeCommand, openMemoRow, test } from "./e2e-helpers";

interface MemoDetailForAssert {
  memo: { edit_view: string };
}

async function findMemoId(page: import("@playwright/test").Page, title: string): Promise<string> {
  const ids = await invokeCommand<string[]>(page, "list_memo_ids", {
    query: {
      offset: 0,
      limit: 10,
      search: title,
      search_mode: "Substring",
      sort: "updatedAt",
      desc: true,
    },
  });
  expect(ids).toHaveLength(1);
  return ids[0];
}

test("备忘录编辑视图按条目持久化", async ({ page }) => {
  const stamp = Date.now();
  const firstTitle = `e2e 编辑视图预览 ${stamp}`;
  const secondTitle = `e2e 编辑视图源码 ${stamp}`;

  await gotoMemosPage(page);
  await createMemoViaUI(page, firstTitle, "第一条");
  const firstId = await findMemoId(page, firstTitle);
  const viewGroup = page.getByRole("group", { name: "编辑视图", exact: true });
  const editor = page.getByLabel("备忘录内容", { exact: true });
  const preview = page.getByRole("region", { name: "Markdown 预览", exact: true });

  await expect(editor).toBeVisible();
  await expect(preview).toBeVisible();
  await viewGroup.getByRole("button", { name: "预览", exact: true }).click();
  await expect(viewGroup.getByRole("button", { name: "预览", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect
    .poll(async () => {
      const detail = await invokeCommand<MemoDetailForAssert>(page, "get_memo", { id: firstId });
      return detail.memo.edit_view;
    })
    .toBe("preview");

  await createMemoViaUI(page, secondTitle, "第二条");
  const secondId = await findMemoId(page, secondTitle);
  await expect(editor).toBeVisible();
  await expect(preview).toBeVisible();
  await viewGroup.getByRole("button", { name: "源码", exact: true }).click();
  await expect(viewGroup.getByRole("button", { name: "源码", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect
    .poll(async () => {
      const detail = await invokeCommand<MemoDetailForAssert>(page, "get_memo", { id: secondId });
      return detail.memo.edit_view;
    })
    .toBe("edit");

  await page.reload();
  await openMemoRow(page, firstTitle);
  await expect(viewGroup.getByRole("button", { name: "预览", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(editor).toBeHidden();
  await expect(preview).toBeVisible();
  expect(
    (await invokeCommand<MemoDetailForAssert>(page, "get_memo", { id: firstId })).memo.edit_view,
  ).toBe("preview");

  await openMemoRow(page, secondTitle);
  await expect(viewGroup.getByRole("button", { name: "源码", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(editor).toBeVisible();
  await expect(preview).toBeHidden();
  expect(
    (await invokeCommand<MemoDetailForAssert>(page, "get_memo", { id: secondId })).memo.edit_view,
  ).toBe("edit");
});
