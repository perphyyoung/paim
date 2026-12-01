/**
 * 笔记引用排序：预览里的图像 / 提示词卡片可拖拽换位，并写回 Markdown 源码。
 */
import path from "node:path";
import { expect } from "@playwright/test";
import { gotoNotesPage, invokeCommand, openNoteRow, test, writePng } from "./e2e-helpers";

test("预览卡片拖拽排序写回 Markdown", async ({ page, app }) => {
  const stamp = Date.now();
  const image1Path = path.join(app.dataDir, `e2e-sort-1-${stamp}.png`);
  const image2Path = path.join(app.dataDir, `e2e-sort-2-${stamp}.png`);
  writePng(image1Path);
  writePng(image2Path);
  const promptTitle = `e2e 排序提示词 ${stamp}`;
  const created = await invokeCommand<{
    prompt: { id: string };
    results: Array<{ image: { id: string; file_name: string } }>;
  }>(page, "create_prompt_with_images", {
    content: promptTitle,
    title: promptTitle,
    imagePaths: [image1Path, image2Path],
  });
  expect(created.results).toHaveLength(2);
  const [image1, image2] = created.results.map((item) => item.image);

  const noteTitle = `e2e 排序笔记 ${stamp}`;
  const content = [
    "开头",
    "",
    `[[paim:image:${image1.id}]] [[paim:image:${image2.id}?h=240]]`,
    "",
    `[[paim:prompt:${created.prompt.id}]]`,
    "",
    "结尾",
  ].join("\n");
  await invokeCommand(page, "create_note", { title: noteTitle, contentMd: content });

  await gotoNotesPage(page);
  await openNoteRow(page, noteTitle);
  await page.getByRole("button", { name: "分栏", exact: true }).click();

  const promptHandle = page.getByRole("button", {
    name: `调整排序：${promptTitle}`,
    exact: true,
  });
  const image2Card = page.getByRole("img", { name: image2.file_name, exact: true });
  const from = await promptHandle.boundingBox();
  const to = await image2Card.boundingBox();
  expect(from).not.toBeNull();
  expect(to).not.toBeNull();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 4, { steps: 8 });
  await page.mouse.up();

  const source = page.getByLabel("笔记内容", { exact: true });
  await expect
    .poll(async () => {
      const value = await source.inputValue();
      const image1At = value.indexOf(`[[paim:image:${image1.id}]]`);
      const promptAt = value.indexOf(`[[paim:prompt:${created.prompt.id}]]`);
      const image2At = value.indexOf(`[[paim:image:${image2.id}?h=240]]`);
      return (
        image1At >= 0 && promptAt > image1At && image2At > promptAt && !value.includes("\n\n\n")
      );
    })
    .toBe(true);
  await expect(page.getByRole("status").filter({ hasText: "已移动到第 2 位" })).toBeVisible();
});
