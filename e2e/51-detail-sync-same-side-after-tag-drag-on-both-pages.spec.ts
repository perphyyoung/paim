/**
 * 主页拖拽加标签后的详情页同步：图像 / 提示词同侧详情重开必须看到新标签。
 * 修复前会命中本侧详情标签缓存，显示旧列表。
 *
 * 相关（detail-sync 族）：e2e/17 / 24 / 52 / 53；标签族相关：e2e/05 / 13 / 26 / 27。
 */
import { expect } from "@playwright/test";
import {
  closeDetail,
  createPromptViaDialog,
  dragTagToCard,
  expectToastAndDismiss,
  findPromptIdByContent,
  getItemTagNames,
  gotoImagesPage,
  gotoPromptsPage,
  openBatchAddTagDialog,
  openImageDetail,
  openPromptDetail,
  test,
  uploadImageWithPrompt,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("图像主页拖拽加标签后：图像详情应显示新标签", async ({ page, app }) => {
  const stamp = Date.now();
  const tag = `e2e-拖拽图像-${stamp}`;
  const first = await uploadImageWithPrompt(page, `e2e 拖拽图像源 ${stamp}`, app.mockImagePath);
  const second = await uploadImageWithPrompt(page, `e2e 拖拽图像目标 ${stamp}`, app.mockImagePath);

  await gotoImagesPage(page);
  const batchInput = await openBatchAddTagDialog(page, first.promptContent);
  await batchInput.fill(tag);
  await batchInput.press("Enter");
  await expectToastAndDismiss(page, "已为 1 张图像添加标签");

  // 先打开目标详情，让本侧标签缓存写入空列表。
  let detail = await openImageDetail(page, second.promptContent);
  await expect(detail).toBeVisible();
  await closeDetail(detail);

  await dragTagToCard(page, tag, second.promptContent);
  await expectToastAndDismiss(page, `已添加标签「${tag}」`);

  detail = await openImageDetail(page, second.promptContent);
  await expect(detail.getByText(tag, { exact: true }).first()).toBeVisible();
  expect(await getItemTagNames(page, "image", second.imageId)).toContain(tag);
  e2eLog.info("[step] 图像详情已同步拖拽添加的标签");
  await closeDetail(detail);
});

test("提示词主页拖拽加标签后：提示词详情应显示新标签", async ({ page }) => {
  const stamp = Date.now();
  const tag = `e2e-拖拽提示词-${stamp}`;
  const first = `e2e 拖拽提示词源 ${stamp}`;
  const second = `e2e 拖拽提示词目标 ${stamp}`;
  await gotoPromptsPage(page);
  await createPromptViaDialog(page, first);
  await createPromptViaDialog(page, second);
  await gotoPromptsPage(page);

  const batchInput = await openBatchAddTagDialog(page, first);
  await batchInput.fill(tag);
  await batchInput.press("Enter");
  await expectToastAndDismiss(page, "已为 1 个提示词添加标签");

  let detail = await openPromptDetail(page, second);
  await expect(detail).toBeVisible();
  await closeDetail(detail);

  await dragTagToCard(page, tag, second);
  await expectToastAndDismiss(page, `已添加标签「${tag}」`);

  detail = await openPromptDetail(page, second);
  await expect(detail.getByText(tag, { exact: true }).first()).toBeVisible();
  const promptId = await findPromptIdByContent(page, second);
  expect(await getItemTagNames(page, "prompt", promptId)).toContain(tag);
  e2eLog.info("[step] 提示词详情已同步拖拽添加的标签");
  await closeDetail(detail);
});
