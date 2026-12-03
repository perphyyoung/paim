/**
 * 跨实体详情字段 / 标签 / 安全评级同步：一侧改了被对侧详情快照缓存的字段，重开对侧详情必须看到新值。
 *
 * 相关（detail-sync 族）：e2e/17 / 24 / 51 / 53。
 * 与 e2e 17（删除态）、e2e 53（关联关系）按变化类型分工；这里只测字段值变化。
 */
import { expect } from "@playwright/test";
import {
  addItemTag,
  cardById,
  closeDetail,
  expectToastAndDismiss,
  gotoImagesPage,
  gotoPromptsPage,
  openBatchAddTagDialog,
  openImageDetail,
  openPromptDetail,
  test,
  uploadImageWithPrompt,
  uploadImagesWithPrompt,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("图像加标签后：提示词详情的关联图像应显示新标签（不命中旧快照）", async ({ page, app }) => {
  const promptContent = `e2e 标签同步 图像→提示词 ${Date.now()}`;
  const { promptContent: created } = await uploadImageWithPrompt(
    page,
    promptContent,
    app.mockImagePath,
  );

  // 先开一次提示词详情：此刻该图无标签，列表（含空标签）写进 relatedImagesCache
  await gotoPromptsPage(page);
  let detail = await openPromptDetail(page, created);
  await expect(detail.getByText("关联图像（1）", { exact: true })).toBeVisible();
  await closeDetail(detail);

  // 在图像详情里加标签（真实 UI 路径）
  await gotoImagesPage(page);
  detail = await openImageDetail(page, created);
  const tag = `e2e-tag-${Date.now()}`;
  const tagInput = page.getByPlaceholder("回车添加单个标签", { exact: true });
  await tagInput.fill(tag);
  await tagInput.press("Enter");
  await expectToastAndDismiss(page, `已添加标签「${tag}」`);
  await closeDetail(detail);
  e2eLog.info(`[step] 已给关联图像加上标签「${tag}」`);

  // 再开提示词详情：关联图像应显示新标签（修复前命中旧快照 → 看不到）
  await gotoPromptsPage(page);
  detail = await openPromptDetail(page, created);
  await expect(detail.getByText(tag, { exact: true }).first()).toBeVisible({ timeout: 5_000 });
  e2eLog.info("[step] 提示词详情已同步到图像新标签");
  await closeDetail(detail);
});

test("提示词改内容后：图像详情的关联提示词文案应同步（不命中旧快照）", async ({ page, app }) => {
  const promptContent = `e2e 内容同步 提示词→图像 ${Date.now()}`;
  const { imageId, promptContent: created } = await uploadImageWithPrompt(
    page,
    promptContent,
    app.mockImagePath,
  );

  // 先开一次图像详情：旧文案写进 relatedPromptsCache
  let detail = await openImageDetail(page, created);
  await expect(detail.getByText(created, { exact: true })).toBeVisible();
  await closeDetail(detail);

  // 提示词详情里改**内容**并保存：编辑态「内容」框带 aria-label → 语义定位到它
  // （不用 `getByRole("textbox").first()` 这类位置式定位：命中的是标题输入框）
  await gotoPromptsPage(page);
  const pd = await openPromptDetail(page, created);
  await pd.getByTitle("编辑", { exact: true }).click();
  const box = pd.getByLabel("提示词内容", { exact: true });
  await box.click();
  await box.press("End");
  const updated = `${created} 已改`;
  await box.type(" 已改");
  await pd.getByRole("button", { name: "保存", exact: true }).click();
  await expectToastAndDismiss(page, "已保存");
  await closeDetail(pd);
  e2eLog.info("[step] 提示词内容已改为带后缀的新文案");

  // 再开图像详情（卡片文案已变 → 按卡片根元素定位）：关联提示词应显示新文案
  await gotoImagesPage(page);
  await cardById(page, imageId).click();
  detail = page.getByRole("dialog", { name: "图像详情" });
  await expect(detail).toBeVisible();
  await expect(detail.getByText(updated, { exact: true })).toBeVisible({ timeout: 5_000 });
  e2eLog.info("[step] 图像详情已同步到提示词新文案");
  await closeDetail(detail);
});

test("批量加标签后：提示词详情的关联图像应显示新标签（批量入口同样要作废快照）", async ({
  page,
  app,
}) => {
  const promptContent = `e2e 批量标签同步 ${Date.now()}`;
  const { promptContent: created } = await uploadImageWithPrompt(
    page,
    promptContent,
    app.mockImagePath,
  );

  // 先开一次提示词详情：此刻该图无标签，列表（含空标签）写进 relatedImagesCache
  await gotoPromptsPage(page);
  let detail = await openPromptDetail(page, created);
  await expect(detail.getByText("关联图像（1）", { exact: true })).toBeVisible();
  await closeDetail(detail);

  // 图像主页：Ctrl 点击卡片进批量模式 → 批量工具栏「添加标签」
  await gotoImagesPage(page);
  const tag = `e2e-batch-tag-${Date.now()}`;
  const input = await openBatchAddTagDialog(page, created);
  await input.fill(tag);
  await input.press("Enter");
  await expectToastAndDismiss(page, "已为 1 张图像添加标签");
  e2eLog.info(`[step] 已通过批量工具栏给关联图像加上标签「${tag}」`);

  // 再开提示词详情：关联图像应显示新标签（修复前命中旧快照 → 看不到）
  await gotoPromptsPage(page);
  detail = await openPromptDetail(page, created);
  await expect(detail.getByText(tag, { exact: true }).first()).toBeVisible({ timeout: 5_000 });
  e2eLog.info("[step] 提示词详情已同步到批量添加的新标签");
  await closeDetail(detail);
});

test("提示词批量加标签后：图像详情的关联提示词应显示新标签（对称入口）", async ({ page, app }) => {
  const promptContent = `e2e 批量标签对称 ${Date.now()}`;
  const { imageId, promptContent: created } = await uploadImageWithPrompt(
    page,
    promptContent,
    app.mockImagePath,
  );

  // 先开一次图像详情：此刻提示词无标签，关联提示词列表（含空标签）写进 relatedPromptsCache
  let detail = await openImageDetail(page, created);
  await expect(detail.getByText(created, { exact: true })).toBeVisible();
  await closeDetail(detail);

  // 提示词主页：Ctrl 点击卡片进批量模式 → 批量工具栏「添加标签」
  await gotoPromptsPage(page);
  const tag = `e2e-batch-prompt-tag-${Date.now()}`;
  const input = await openBatchAddTagDialog(page, created);
  await input.fill(tag);
  await input.press("Enter");
  await expectToastAndDismiss(page, "已为 1 个提示词添加标签");
  e2eLog.info(`[step] 已通过批量工具栏给提示词加上标签「${tag}」`);

  // 再开图像详情：关联提示词的标签应同步（修复前命中旧快照）
  await gotoImagesPage(page);
  await cardById(page, imageId).click();
  detail = page.getByRole("dialog", { name: "图像详情" });
  await expect(detail).toBeVisible();
  await expect(detail.getByText(tag, { exact: true }).first()).toBeVisible({ timeout: 5_000 });
  e2eLog.info("[step] 图像详情已同步到提示词批量添加的新标签");
  await closeDetail(detail);
});

test("标签管理改名后：提示词详情里关联图像的标签应同步为新名", async ({ page, app }) => {
  const content = `e2e 标签改名同步 ${Date.now()}`;
  const { imageId } = await uploadImageWithPrompt(page, content, app.mockImagePath);
  const oldTag = `e2e-old-${Date.now()}`;
  const newTag = `e2e-new-${Date.now()}`;
  await addItemTag(page, "image", imageId, oldTag);

  // 先开提示词详情：关联图像快照里已有 oldTag
  await gotoPromptsPage(page);
  let detail = await openPromptDetail(page, content);
  await expect(detail.getByText(oldTag, { exact: true }).first()).toBeVisible();
  await closeDetail(detail);

  // 图像主页标签管理里重命名（走 UI，才能命中 onTagManagerSaved 的失效钩子）
  await gotoImagesPage(page);
  await page.getByRole("button", { name: "管理", exact: true }).click();
  await expect(page.getByText("图像标签管理")).toBeVisible();
  // 本文件前面的用例可能已创建其他标签：先搜索过滤，确保「重命名」按钮只对应 oldTag
  await page.getByPlaceholder("搜索标签…", { exact: true }).fill(oldTag);
  await page.getByTitle("重命名", { exact: true }).first().click();
  const dlg = page.getByRole("dialog", { name: "更新标签" });
  await dlg.getByPlaceholder("请输入名称…", { exact: true }).fill(newTag);
  await dlg.getByRole("button", { name: "确定", exact: true }).click();
  await expectToastAndDismiss(page, "标签已更新");
  // 关闭标签管理：用弹窗内的关闭按钮（语义化，不再点遮罩坐标）
  await page
    .getByRole("dialog", { name: "图像标签管理" })
    .getByTitle("关闭", { exact: true })
    .click();
  e2eLog.info(`[step] 已把标签「${oldTag}」重命名为「${newTag}」`);

  // 重开提示词详情：关联图像标签应为新名（修复前命中旧快照 → 仍是旧名）
  await gotoPromptsPage(page);
  detail = await openPromptDetail(page, content);
  await expect(detail.getByText(newTag, { exact: true }).first()).toBeVisible({ timeout: 5_000 });
  await expect(detail.getByText(oldTag, { exact: true })).toHaveCount(0);
  e2eLog.info("[step] 提示词详情已同步到标签改名");
  await closeDetail(detail);
});

test("提示词详情加标签后：图像详情的「提示词标签」应同步", async ({ page, app }) => {
  const content = `e2e 提示词标签同步 ${Date.now()}`;
  const { imageId } = await uploadImageWithPrompt(page, content, app.mockImagePath);

  // 先开图像详情：关联提示词快照里标签为空
  let detail = await openImageDetail(page, content);
  await expect(detail.getByText(content, { exact: true })).toBeVisible();
  await closeDetail(detail);

  // 提示词详情里加标签（详情内标签输入框）
  await gotoPromptsPage(page);
  const promptDetail = await openPromptDetail(page, content);
  const tag = `e2e-prompt-tag-${Date.now()}`;
  const tagInput = page.getByPlaceholder("回车添加单个标签", { exact: true });
  await tagInput.fill(tag);
  await tagInput.press("Enter");
  await expectToastAndDismiss(page, `已添加标签「${tag}」`);
  await closeDetail(promptDetail);
  e2eLog.info(`[step] 已给提示词加上标签「${tag}」`);

  // 重开图像详情：提示词标签应同步（修复前命中旧快照 → 看不到）
  await gotoImagesPage(page);
  await cardById(page, imageId).click();
  detail = page.getByRole("dialog", { name: "图像详情" });
  await expect(detail).toBeVisible();
  await expect(detail.getByText(tag, { exact: true }).first()).toBeVisible({ timeout: 5_000 });
  e2eLog.info("[step] 图像详情已同步到提示词新标签");
  await closeDetail(detail);
});

test("图像改安全评级后：其他图像详情里该提示词的安全状态应同步（缓存整池作废）", async ({
  page,
  app,
}) => {
  // 一次上传两张图并关联同一提示词：select_images 覆盖为多张（helper 结束后复位为单张）
  const content = `e2e 安全联动 ${Date.now()}`;
  const { imageIds } = await uploadImagesWithPrompt(page, content, app.mockImagePaths);
  const [imageA, imageB] = imageIds;
  expect(imageA && imageB && imageA !== imageB, "应上传两张不同图像").toBeTruthy();

  // 先开一次图像 B 详情：关联提示词写进 relatedPromptsCache
  await expect(cardById(page, imageB)).toBeVisible({ timeout: 5_000 });
  await cardById(page, imageB).click();
  let detail = page.getByRole("dialog", { name: "图像详情" });
  await expect(detail).toBeVisible();
  await expect(detail.getByText(content, { exact: true })).toBeVisible();
  await closeDetail(detail);

  // 图像 A 详情里把安全评级切为「敏感」（导入默认是安全）：会同步到关联提示词（DB），并应作废其他图像的缓存
  await cardById(page, imageA).click();
  detail = page.getByRole("dialog", { name: "图像详情" });
  await expect(detail).toBeVisible();
  await detail.getByTitle("安全", { exact: true }).click();
  await expectToastAndDismiss(page, "已标记为敏感");
  await closeDetail(detail);
  e2eLog.info("[step] 已在图像 A 把安全评级切为敏感");

  // 重开图像 B 详情 → 编辑提示词：提示词详情的安全开关应为「敏感」（修复前命中旧缓存 → 仍是安全）
  await cardById(page, imageB).click();
  detail = page.getByRole("dialog", { name: "图像详情" });
  await expect(detail).toBeVisible();
  await detail.getByTitle("编辑提示词", { exact: true }).click();
  const promptDetail = page.getByRole("dialog", { name: "提示词详情" });
  await expect(promptDetail).toBeVisible();
  await expect(promptDetail.getByTitle("敏感", { exact: true })).toBeVisible({ timeout: 5_000 });
  e2eLog.info("[step] 图像 B 的提示词编辑弹窗已同步到新安全评级");
  await closeDetail(promptDetail);
  await closeDetail(detail);
});
