/**
 * 坏引用占位符只渲染局部错误 chip，合法引用仍正常显示。
 */
import path from "node:path";
import { expect } from "@playwright/test";
import { gotoNotesPage, invokeCommand, openNoteRow, test, writePng } from "./e2e-helpers";

test("坏引用只局部降级渲染", async ({ page, app }) => {
  const stamp = Date.now();
  const imagePath = path.join(app.dataDir, `e2e-bad-ref-${stamp}.png`);
  writePng(imagePath);
  const promptTitle = `e2e 坏引用提示词 ${stamp}`;
  const created = await invokeCommand<{
    prompt: { id: string };
    results: Array<{ image: { id: string; file_name: string } }>;
  }>(page, "create_prompt_with_images", {
    content: promptTitle,
    title: promptTitle,
    imagePaths: [imagePath],
  });
  const image = created.results[0].image;
  const badRef = `[[paim:image:${image.id}]`;
  const openBadRef = `[paim:image:${image.id}]]`;
  const validRef = `[[paim:image:${image.id}]]`;

  const noteTitle = `e2e 坏引用笔记 ${stamp}`;
  await invokeCommand(page, "create_note", {
    title: noteTitle,
    contentMd: [
      "开头",
      "",
      `${badRef} ${validRef}`,
      "",
      openBadRef,
      "",
      `[[paim:prompt:${created.prompt.id}]]`,
      "",
      "结尾",
    ].join("\n"),
  });

  await gotoNotesPage(page);
  await openNoteRow(page, noteTitle);
  const preview = page.getByRole("region", { name: "Markdown 预览", exact: true });

  await expect(preview.getByRole("img", { name: image.file_name, exact: true })).toBeVisible();
  await expect(preview.getByRole("heading", { name: promptTitle, exact: true })).toBeVisible();
  const closeChip = preview.getByTitle("引用格式错误：缺少右中括号", { exact: true });
  await expect(closeChip).toContainText(badRef);
  await expect(closeChip).not.toContainText("!");
  await expect(preview.getByTitle("引用格式错误：缺少左中括号", { exact: true })).toBeVisible();
  await expect(preview.getByText("结尾", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "分栏", exact: true }).click();
  const highlight = page.locator("[data-note-source-highlight]").first();
  const source = page.getByLabel("笔记内容", { exact: true });
  await expect(highlight.locator(".note-source-ref-invalid")).toHaveCount(2);
  await expect(highlight.locator(".note-source-ref-invalid").first()).toHaveText(badRef);
  await expect(highlight.locator(".note-source-ref-image").first()).toHaveText(validRef);
  await expect
    .poll(async () => {
      const highlightText = await highlight.evaluate((el) => el.textContent ?? "");
      const sourceText = await source.inputValue();
      return highlightText === `${sourceText}\n`;
    })
    .toBe(true);
});
