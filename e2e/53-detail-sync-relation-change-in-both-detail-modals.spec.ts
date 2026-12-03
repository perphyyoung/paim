/**
 * 跨实体详情关联关系同步：新建关联、解除关联、替换图像、合并提示词后，对侧详情重开必须看到新关系。
 *
 * 相关（detail-sync 族）：e2e/17 / 24 / 51 / 52。
 * 与 e2e 17（删除态）、e2e 52（字段 / 标签）按变化类型分工。
 */
import path from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  cardById,
  clearSimilarityThresholds,
  closeDetail,
  expectToastAndDismiss,
  findPromptIdByContent,
  gotoImagesPage,
  gotoPromptsPage,
  indexBothSimilarityKinds,
  lowerThresholdToZeroAndRequery,
  openImageDetail,
  openPromptDetail,
  openSimilarSearchFromPromptDetail,
  similarResultCard,
  similarResultPane,
  test,
  uploadImageWithPrompt,
  writePng,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

/// 打开图像详情 → 右键内容图 → 「替换图像」（select_images 测试缝返回 mock 路径）。
/// 返回详情定位器：替换成功后详情仍开着，调用方需自行关闭再切页。
async function replaceImageViaDetail(page: Page, cardText: string): Promise<Locator> {
  const detail = await openImageDetail(page, cardText);
  await detail.getByRole("img").click({ button: "right" });
  await page.getByRole("button", { name: "替换图像" }).click();
  return detail;
}

test("新建提示词并选择已有图像后：图像详情的关联提示词应多出新条", async ({ page, app }) => {
  const first = await uploadImageWithPrompt(
    page,
    `e2e 新建关联 A ${Date.now()}`,
    app.mockImagePath,
  );

  // 先开一次图像详情：此刻只有 1 条关联提示词，快照写进 relatedPromptsCache
  let detail = await openImageDetail(page, first.promptContent);
  await expect(detail.getByText(first.promptContent, { exact: true })).toBeVisible();
  await closeDetail(detail);

  // 提示词主页新建提示词，并选择同一张已导入图像（selectImages 测试缝返回 mock 图路径）
  await gotoPromptsPage(page);
  await page.getByRole("button", { name: "新建提示词" }).click();
  const content = `e2e 新建关联 B ${Date.now()}`;
  await page.getByPlaceholder("输入提示词内容...", { exact: true }).fill(content);
  await page.getByRole("button", { name: "选择图像", exact: true }).click();
  await expect(page.getByText(path.basename(app.mockImagePath))).toBeVisible();
  await page.getByRole("button", { name: "确定", exact: true }).click();
  await expectToastAndDismiss(page, "提示词已创建");
  e2eLog.info("[step] 已新建提示词并关联已有图像");

  // 重开图像详情：关联提示词应为 2 条（修复前命中旧快照 → 看不到新条）
  await gotoImagesPage(page);
  await cardById(page, first.imageId).click();
  detail = page.getByRole("dialog", { name: "图像详情" });
  await expect(detail).toBeVisible();
  // 多引时左上入口文案变为「编辑提示词 (1)」（单引时是「编辑提示词」）——
  // 关联列表多引只显示标题、不显示内容，故用入口文案判断条数
  await expect(detail.getByTitle("编辑提示词", { exact: true })).toHaveText("编辑提示词 (1)", {
    timeout: 5_000,
  });
  e2eLog.info("[step] 图像详情已同步到新建提示词入口新增的关联");
  await closeDetail(detail);
});

test("提示词详情移除关联图像后：图像详情不再显示该提示词", async ({ page, app }) => {
  const content = `e2e 解除关联提示词 ${Date.now()}`;
  const { imageId } = await uploadImageWithPrompt(page, content, app.mockImagePath);

  // 先开一次图像详情：关联提示词写进 relatedPromptsCache
  let detail = await openImageDetail(page, content);
  await expect(detail.getByText(content, { exact: true })).toBeVisible();
  await closeDetail(detail);

  // 提示词详情里移除该关联图像（hover 卡片的「移除关联」→ 确认「移除」）
  await gotoPromptsPage(page);
  const promptDetail = await openPromptDetail(page, content);
  await promptDetail.getByTitle("移除关联", { exact: true }).first().click();
  await page.getByRole("button", { name: "移除", exact: true }).click();
  await expectToastAndDismiss(page, "已移除关联图像");
  await closeDetail(promptDetail);
  e2eLog.info("[step] 已在提示词详情移除关联图像");

  // 重开图像详情：关联提示词应为空（关系变化也要作废对侧快照）
  await gotoImagesPage(page);
  await cardById(page, imageId).click();
  detail = page.getByRole("dialog", { name: "图像详情" });
  await expect(detail).toBeVisible();
  await expect(detail.getByText("— 暂无关联提示词 —", { exact: true })).toBeVisible({
    timeout: 5_000,
  });
  e2eLog.info("[step] 图像详情已同步到解除关联");
  await closeDetail(detail);
});

test("替换图像后：提示词详情的关联图像缩略图应换成新图", async ({ page, app }) => {
  const content = `e2e 替换同步 ${Date.now()}`;
  await uploadImageWithPrompt(page, content, app.mockImagePath);

  // 先开提示词详情，记录关联图像的缩略图 src
  await gotoPromptsPage(page);
  let detail = await openPromptDetail(page, content);
  const oldSrc = await detail.getByRole("img").first().getAttribute("src");
  expect(oldSrc, "关联图像应有缩略图").toBeTruthy();
  await closeDetail(detail);

  // 覆写 mock 图内容（不同颜色 → 不同 md5）后在图像详情替换
  await gotoImagesPage(page);
  writePng(app.mockImagePath);
  const imageDetail = await replaceImageViaDetail(page, content);
  await expectToastAndDismiss(page, "替换成功");
  await closeDetail(imageDetail);

  // 重开提示词详情：缩略图 src 应变化（修复前命中旧快照 → 仍是旧图）
  await gotoPromptsPage(page);
  detail = await openPromptDetail(page, content);
  await expect(detail.getByRole("img").first()).not.toHaveAttribute("src", oldSrc!, {
    timeout: 5_000,
  });
  e2eLog.info("[step] 提示词详情已同步到替换后的新图");
  await closeDetail(detail);
});

test("合并提示词后：图像详情的关联提示词应换成合并后的新条", async ({ page, app }) => {
  const stamp = Date.now();
  const source = `e2e merge sync ${stamp} alpha solo dress`;
  const other = `e2e merge sync ${stamp} beta solo dress`;
  const up1 = await uploadImageWithPrompt(page, source, app.mockImagePath);
  await uploadImageWithPrompt(page, other, app.mockImagePath);
  await indexBothSimilarityKinds(page);

  // 先开图像（source 关联的那张）详情：关联提示词快照写入 relatedPromptsCache
  await gotoImagesPage(page);
  await cardById(page, up1.imageId).click();
  let detail = page.getByRole("dialog", { name: "图像详情" });
  await expect(detail).toBeVisible();
  await expect(detail.getByText(source, { exact: true })).toBeVisible();
  await closeDetail(detail);

  // 提示词详情 → 相似搜索 → 点另一条结果卡右上角的合并图标 → 合并
  await gotoPromptsPage(page);
  const pd = await openPromptDetail(page, source);
  const modal = await openSimilarSearchFromPromptDetail(page, pd);
  const promptPane = similarResultPane(modal, "prompt");
  await lowerThresholdToZeroAndRequery(promptPane);
  await expect(promptPane.getByText(other, { exact: true })).toBeVisible({ timeout: 5_000 });
  const otherId = await findPromptIdByContent(page, other);
  await similarResultCard(promptPane, otherId)
    .getByRole("button", { name: "合并提示词", exact: true })
    .click();

  const mergeDialog = page.getByRole("dialog", { name: "合并提示词" });
  await expect(mergeDialog).toBeVisible({ timeout: 3_000 });
  const mergedContent = await mergeDialog.getByRole("textbox", { name: "目标提示词" }).inputValue();
  await mergeDialog.getByRole("button", { name: "合并", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "确认合并", exact: true });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "合并", exact: true }).click();
  await expectToastAndDismiss(page, "已合并为 1 条提示词");
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 5_000 });
  e2eLog.info("[step] 提示词已合并并回到主页");

  // 重开图像详情：旧提示词内容消失、应显示合并后的新内容（修复前命中旧快照 → 仍是旧条）
  await gotoImagesPage(page);
  await cardById(page, up1.imageId).click();
  detail = page.getByRole("dialog", { name: "图像详情" });
  await expect(detail).toBeVisible();
  await expect(detail.getByText(mergedContent, { exact: true })).toBeVisible({ timeout: 5_000 });
  await expect(detail.getByText(source, { exact: true })).toHaveCount(0);
  e2eLog.info("[step] 图像详情已同步到合并后的新提示词");
  await closeDetail(detail);
  await clearSimilarityThresholds(page);
});
