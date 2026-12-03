/**
 * 分栏预览中点击引用卡片：源码 textarea 选中对应占位符并滚动到可见位置。
 */
import path from "node:path";
import { expect } from "@playwright/test";
import { gotoNotesPage, invokeCommand, openNoteRow, test, writePng } from "./e2e-helpers";

test("分栏点击引用卡片定位源码占位符", async ({ page, app }) => {
  const stamp = Date.now();
  const imagePath = path.join(app.dataDir, `e2e-locate-${stamp}.png`);
  writePng(imagePath);
  const promptTitle = `e2e 定位提示词 ${stamp}`;
  const created = await invokeCommand<{
    prompt: { id: string };
    results: Array<{ image: { id: string; file_name: string } }>;
  }>(page, "create_prompt_with_images", {
    content: promptTitle,
    title: promptTitle,
    imagePaths: [imagePath],
  });
  const image = created.results[0].image;

  const prefix = Array.from(
    { length: 80 },
    (_, i) => `第 ${i + 1} 段正文，用于把引用推到滚动区域之外。`,
  ).join("\n\n");
  const imageSnippet = `[[paim:image:${image.id}]]`;
  const promptSnippet = `[[paim:prompt:${created.prompt.id}]]`;
  const noteTitle = `e2e 定位笔记 ${stamp}`;
  await invokeCommand(page, "create_note", {
    title: noteTitle,
    contentMd: `${prefix}\n\n${imageSnippet}\n\n${promptSnippet}`,
  });

  await gotoNotesPage(page);
  await openNoteRow(page, noteTitle);
  await page.getByRole("button", { name: "分栏", exact: true }).click();

  const preview = page.getByRole("region", { name: "Markdown 预览", exact: true });
  const source = page.getByLabel("笔记内容", { exact: true });
  const original = await source.inputValue();
  const promptAt = original.indexOf(promptSnippet);
  const imageAt = original.indexOf(imageSnippet);
  expect(promptAt).toBeGreaterThan(-1);
  expect(imageAt).toBeGreaterThan(-1);

  await preview.getByRole("heading", { name: promptTitle, exact: true }).click();
  await expect
    .poll(async () => {
      const state = await source.evaluate((el) => {
        const ta = el as HTMLTextAreaElement;
        return {
          start: ta.selectionStart,
          end: ta.selectionEnd,
          focused: document.activeElement === ta,
          scrollTop: ta.scrollTop,
        };
      });
      return (
        state.start === promptAt &&
        state.end === promptAt + promptSnippet.length &&
        state.focused &&
        state.scrollTop > 0
      );
    })
    .toBe(true);

  const imageLocate = preview.getByRole("button", {
    name: `在源码中定位：${image.file_name}`,
    exact: true,
  });
  await imageLocate.focus();
  await page.keyboard.press("Enter");
  const imageState = await source.evaluate((el) => {
    const ta = el as HTMLTextAreaElement;
    return { start: ta.selectionStart, end: ta.selectionEnd };
  });
  expect(imageState.start).toBe(imageAt);
  expect(imageState.end).toBe(imageAt + imageSnippet.length);
});
