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

test("源码区行操作快捷键：Alt+↑/↓ 移动、Ctrl+D 删除、可撤销、边界不动", async ({ page }) => {
  const title = `e2e 行操作 ${Date.now()}`;
  await gotoNotesPage(page);
  await createNoteViaUI(page, title, "甲\n乙\n丙");

  const viewGroup = page.getByRole("group", { name: "编辑视图", exact: true });
  await viewGroup.getByRole("button", { name: "源码", exact: true }).click();
  const editor = page.getByLabel("笔记内容", { exact: true });
  await expect(editor).toBeVisible();

  // 光标在第 2 行「乙」：Alt+↓ 把「乙」与「丙」交换。
  await editor.click();
  await editor.evaluate((el: HTMLTextAreaElement) => {
    const at = el.value.indexOf("乙") + 1;
    el.setSelectionRange(at, at);
  });
  await page.keyboard.press("Alt+ArrowDown");
  await expect(editor).toHaveValue("甲\n丙\n乙");

  // 撤销恢复（行操作走 setDraftWithHistory，进 noteHistory）。
  await page.keyboard.press("Control+z");
  await expect(editor).toHaveValue("甲\n乙\n丙");

  // Ctrl+D 删掉光标所在行「乙」。
  await editor.evaluate((el: HTMLTextAreaElement) => {
    const at = el.value.indexOf("乙") + 1;
    el.setSelectionRange(at, at);
  });
  await page.keyboard.press("Control+d");
  await expect(editor).toHaveValue("甲\n丙");
  await page.keyboard.press("Control+z");
  await expect(editor).toHaveValue("甲\n乙\n丙");

  // 边界：末行再 Alt+↓ 不动；首行 Alt+↑ 不动。
  await editor.evaluate((el: HTMLTextAreaElement) => {
    const at = el.value.indexOf("丙") + 1;
    el.setSelectionRange(at, at);
  });
  await page.keyboard.press("Alt+ArrowDown");
  await expect(editor).toHaveValue("甲\n乙\n丙");
  await editor.evaluate((el: HTMLTextAreaElement) => {
    el.setSelectionRange(0, 0);
  });
  await page.keyboard.press("Alt+ArrowUp");
  await expect(editor).toHaveValue("甲\n乙\n丙");
});

test("长笔记不撑出整页滚动条", async ({ page }) => {
  const title = `e2e 长笔记滚动 ${Date.now()}`;
  const content = Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 行填充文本`).join("\n");
  await gotoNotesPage(page);
  await createNoteViaUI(page, title, content);

  const preview = page.getByRole("region", { name: "Markdown 预览", exact: true });
  await expect(preview).toBeVisible();

  // 内容超一屏：html 不应整页滚动（最右侧那条），预览容器仍自己内部滚动。
  const metrics = await page.evaluate(() => {
    const de = document.documentElement;
    const el = document.querySelector("[data-note-preview]")!;
    return {
      htmlScroll: de.scrollHeight - de.clientHeight,
      previewScroll: el.scrollHeight - el.clientHeight,
    };
  });
  expect(metrics.htmlScroll).toBe(0);
  expect(metrics.previewScroll).toBeGreaterThan(0);
});
