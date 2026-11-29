/**
 * 提示词详情导入图像时的安全评级继承：覆盖「从外界导入」与「图像选择界面导入」两个入口。
 * 只同步本次新增关联的图像，不刷新已有关联的图像。
 */
import path from "node:path";
import { expect } from "@playwright/test";
import {
  createPromptViaDialog,
  expectToastAndDismiss,
  getImageFlags,
  getImagePromptsMap,
  gotoPromptsPage,
  invokeCommand,
  openPromptDetail,
  test,
  uploadImagesWithPrompt,
  writePng,
} from "./e2e-helpers";

test("从外界导入：图像继承提示词的安全评级", async ({ page, app }) => {
  const promptContent = `e2e 外界导入继承安全 ${Date.now()}`;
  await gotoPromptsPage(page);
  await createPromptViaDialog(page, promptContent);
  const detail = await openPromptDetail(page, promptContent);

  await detail.getByTitle("安全", { exact: true }).click();
  await expect(detail.getByRole("checkbox", { name: "安全评级", exact: true })).not.toBeChecked();
  await expectToastAndDismiss(page, "已标记为敏感");

  writePng(app.mockImagePath);
  await detail.getByRole("button", { name: "从外界导入图像", exact: true }).click();
  await expectToastAndDismiss(page, "已导入并关联 1 张图像");

  const promptMap = await getImagePromptsMap(page);
  const imageId = Object.entries(promptMap).find(([, contents]) =>
    contents.includes(promptContent),
  )?.[0];
  expect(imageId, "导入的图像应关联到当前提示词").toBeTruthy();
  expect((await getImageFlags(page, imageId!)).is_safe, "应继承敏感评级").toBe(false);
});

test("从图像选择界面导入：图像继承提示词的安全评级", async ({ page, app }) => {
  const seedContent = `e2e 选择器继承安全种子 ${Date.now()}`;
  const imagePath = app.mockImagePaths[1];
  const { imageIds } = await uploadImagesWithPrompt(page, seedContent, [imagePath]);
  expect(imageIds).toHaveLength(1);
  const imageId = imageIds[0];
  await invokeCommand(page, "update_image_detail", {
    id: imageId,
    fileName: null,
    note: null,
    isFavorite: null,
    isSafe: false,
  });
  expect((await getImageFlags(page, imageId)).is_safe, "前置图像应为敏感").toBe(false);

  const promptContent = `e2e 选择器继承安全 ${Date.now()}`;
  await gotoPromptsPage(page);
  await createPromptViaDialog(page, promptContent);
  const detail = await openPromptDetail(page, promptContent);
  await expect(detail.getByRole("checkbox", { name: "安全评级", exact: true })).toBeChecked();

  await detail.getByRole("button", { name: "从图像选择界面导入", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "图像选择界面" });
  await picker.getByTitle(path.basename(imagePath), { exact: true }).click();
  await picker.getByRole("button", { name: "导入", exact: true }).click();
  await expect(picker).toBeHidden();
  await expectToastAndDismiss(page, "已关联所选图像");

  expect((await getImageFlags(page, imageId)).is_safe, "应继承提示词的安全评级").toBe(true);
});
