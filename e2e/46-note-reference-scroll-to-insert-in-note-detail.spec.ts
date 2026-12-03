/**
 * 插入引用后：源码 textarea 滚到 caret，预览滚动到新插入的引用卡片。
 */
import { expect } from "@playwright/test";
import { createNoteViaUI, gotoNotesPage, invokeCommand, test, writePng } from "./e2e-helpers";

test("插入引用后源码和预览都滚到插入位置", async ({ page, app }) => {
  const stamp = Date.now();
  writePng(app.mockImagePath);
  const created = await invokeCommand<{
    results: Array<{ image: { id: string; file_name: string } }>;
  }>(page, "create_prompt_with_images", {
    content: `e2e 引用定位 ${stamp}`,
    title: null,
    imagePaths: [app.mockImagePath],
  });
  expect(created.results).toHaveLength(1);
  const fileName = created.results[0].image.file_name;

  const body = Array.from(
    { length: 60 },
    (_, i) => `第 ${i + 1} 段正文，用于把插入点推到滚动区域之外。`,
  ).join("\n\n");
  await gotoNotesPage(page);
  await createNoteViaUI(page, `e2e 引用定位笔记 ${stamp}`, body);

  await page.getByRole("button", { name: "添加引用", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "选择引用", exact: true });
  await picker.getByRole("button", { name: `选择图像 ${fileName}`, exact: true }).click();
  await picker.getByRole("button", { name: "插入引用", exact: true }).click();
  await expect(picker).toBeHidden();

  const source = page.getByLabel("笔记内容", { exact: true });
  await expect(source).toBeFocused();
  const sourceState = await source.evaluate((el) => {
    const ta = el as HTMLTextAreaElement;
    return {
      caret: ta.selectionStart,
      scrollTop: ta.scrollTop,
      scrollHeight: ta.scrollHeight,
      clientHeight: ta.clientHeight,
    };
  });
  expect(sourceState.caret).toBeGreaterThan(body.length);
  expect(sourceState.scrollTop).toBeGreaterThan(
    sourceState.scrollHeight - sourceState.clientHeight - 80,
  );

  const preview = page.getByRole("region", { name: "Markdown 预览", exact: true });
  const previewState = await preview.evaluate((el) => ({
    scrollTop: el.scrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(previewState.scrollTop).toBeGreaterThan(
    previewState.scrollHeight - previewState.clientHeight - 120,
  );

  const insertedImage = preview.getByRole("img", { name: fileName, exact: true });
  await expect(insertedImage).toBeVisible();
  const imageBox = await insertedImage.boundingBox();
  const previewBox = await preview.boundingBox();
  expect(imageBox).not.toBeNull();
  expect(previewBox).not.toBeNull();
  const bottomGap = previewBox!.y + previewBox!.height - (imageBox!.y + imageBox!.height);
  expect(bottomGap).toBeGreaterThanOrEqual(0);
  expect(bottomGap).toBeLessThan(80);
});
