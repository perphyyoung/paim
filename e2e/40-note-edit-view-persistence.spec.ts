/**
 * 笔记编辑视图：默认分栏，用户切换状态按笔记写入 SQLite，刷新与切换条目后保持。
 */
import { expect } from "@playwright/test";
import { createNoteViaUI, gotoNotesPage, invokeCommand, openNoteRow, test } from "./e2e-helpers";

interface NoteDetailForAssert {
  note: { edit_view: string };
}

async function findNoteId(page: import("@playwright/test").Page, title: string): Promise<string> {
  const ids = await invokeCommand<string[]>(page, "list_note_ids", {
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

test("笔记编辑视图按条目持久化", async ({ page }) => {
  const stamp = Date.now();
  const firstTitle = `e2e 编辑视图预览 ${stamp}`;
  const secondTitle = `e2e 编辑视图源码 ${stamp}`;

  await gotoNotesPage(page);
  await createNoteViaUI(page, firstTitle, "第一条");
  const firstId = await findNoteId(page, firstTitle);
  const viewGroup = page.getByRole("group", { name: "编辑视图", exact: true });
  const editor = page.getByLabel("笔记内容", { exact: true });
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
      const detail = await invokeCommand<NoteDetailForAssert>(page, "get_note", { id: firstId });
      return detail.note.edit_view;
    })
    .toBe("preview");

  await createNoteViaUI(page, secondTitle, "第二条");
  const secondId = await findNoteId(page, secondTitle);
  await expect(editor).toBeVisible();
  await expect(preview).toBeVisible();
  await viewGroup.getByRole("button", { name: "源码", exact: true }).click();
  await expect(viewGroup.getByRole("button", { name: "源码", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect
    .poll(async () => {
      const detail = await invokeCommand<NoteDetailForAssert>(page, "get_note", { id: secondId });
      return detail.note.edit_view;
    })
    .toBe("edit");

  await page.reload();
  await openNoteRow(page, firstTitle);
  await expect(viewGroup.getByRole("button", { name: "预览", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(editor).toBeHidden();
  await expect(preview).toBeVisible();
  expect(
    (await invokeCommand<NoteDetailForAssert>(page, "get_note", { id: firstId })).note.edit_view,
  ).toBe("preview");

  await openNoteRow(page, secondTitle);
  await expect(viewGroup.getByRole("button", { name: "源码", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(editor).toBeVisible();
  await expect(preview).toBeHidden();
  expect(
    (await invokeCommand<NoteDetailForAssert>(page, "get_note", { id: secondId })).note.edit_view,
  ).toBe("edit");
});
