/**
 * 分栏编辑双向定位：预览点击引用卡片 → 源码 textarea 选中占位符；
 * 对称方向：点击源码里的引用占位符 → 预览滚到对应卡片并短暂描边。
 */
import path from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  gotoNotesPage,
  invokeCommand,
  openNoteRow,
  test,
  writePng,
  type AppHandle,
} from "./e2e-helpers";

interface SplitLocateFixture {
  preview: Locator;
  source: Locator;
  promptTitle: string;
  promptSnippet: string;
  imageSnippet: string;
  image: { id: string; file_name: string };
}

/// 建一条带图像 + 提示词的长笔记（80 段正文把引用推到预览滚动区外），打开并切到分栏。
/// 仅本文件两个用例共用，按复用约定留在文件内不抽 e2e-helpers。
async function openSplitNote(page: Page, app: AppHandle): Promise<SplitLocateFixture> {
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
  // 命令缝写库绕过 UI：同文件上一用例已停在笔记页时单纯导航不会重载列表，需刷新缓存。
  await page.getByTitle(/刷新缓存/).click();

  await gotoNotesPage(page);
  await openNoteRow(page, noteTitle);
  await page.getByRole("button", { name: "分栏", exact: true }).click();

  const preview = page.getByRole("region", { name: "Markdown 预览", exact: true });
  const source = page.getByLabel("笔记内容", { exact: true });
  return { preview, source, promptTitle, promptSnippet, imageSnippet, image };
}

test("分栏点击引用卡片定位源码占位符", async ({ page, app }) => {
  const { preview, source, promptTitle, promptSnippet, imageSnippet, image } = await openSplitNote(
    page,
    app,
  );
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

test("分栏点击源码引用占位符定位预览卡片", async ({ page, app }) => {
  const { preview, source, promptTitle } = await openSplitNote(page, app);

  await preview.evaluate((el) => {
    el.scrollTop = 0;
  });
  const clickPoint = await source.evaluate((el) => {
    const ta = el as HTMLTextAreaElement;
    ta.scrollTop = ta.scrollHeight;
    const cs = getComputedStyle(ta);
    return {
      x: parseFloat(cs.paddingLeft) + 6,
      y: ta.clientHeight - parseFloat(cs.paddingBottom) - parseFloat(cs.lineHeight) / 2,
    };
  });
  await source.click({ position: clickPoint });
  const promptCard = preview.locator('[data-note-ref-index="1"]');
  await expect(promptCard).toHaveClass(/is-preview-located/);
  expect(await preview.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(page.getByRole("status").filter({ hasText: "已在预览中定位" })).toContainText(
    promptTitle,
  );
});
