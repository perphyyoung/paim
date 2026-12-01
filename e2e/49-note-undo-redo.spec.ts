/**
 * 笔记撤销 / 重做：输入与插入引用都可回退，重做使用 Ctrl+Y。
 */
import path from "node:path";
import { expect } from "@playwright/test";
import { createNoteViaUI, gotoNotesPage, invokeCommand, test, writePng } from "./e2e-helpers";

test("笔记编辑支持撤销与 Ctrl+Y 重做", async ({ page, app }) => {
  const stamp = Date.now();
  const imagePath = path.join(app.dataDir, `e2e-undo-${stamp}.png`);
  writePng(imagePath);
  const created = await invokeCommand<{
    results: Array<{ image: { id: string; file_name: string } }>;
  }>(page, "create_prompt_with_images", {
    content: `e2e 撤销造数 ${stamp}`,
    title: null,
    imagePaths: [imagePath],
  });
  const image = created.results[0].image;
  const snippet = `[[paim:image:${image.id}]]`;

  await gotoNotesPage(page);
  await createNoteViaUI(page, `e2e 撤销笔记 ${stamp}`, "初始");

  const source = page.getByLabel("笔记内容", { exact: true });
  await source.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" 追加");
  await expect(source).toHaveValue("初始 追加");

  await source.press("Control+z");
  await expect(source).toHaveValue("初始");
  await source.press("Control+y");
  await expect(source).toHaveValue("初始 追加");

  await page.getByRole("button", { name: "添加引用", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "选择引用", exact: true });
  await picker.getByRole("button", { name: `选择图像 ${image.file_name}`, exact: true }).click();
  await picker.getByRole("button", { name: "插入引用", exact: true }).click();
  await expect(picker).toBeHidden();
  await expect.poll(async () => source.inputValue()).toContain(snippet);

  await source.press("Control+z");
  await expect.poll(async () => source.inputValue()).not.toContain(snippet);
  await source.press("Control+y");
  await expect.poll(async () => source.inputValue()).toContain(snippet);
});
