/**
 * 相似度检索的源入口变体 e2e：关联图入口、四入口源缩略图、图像详情提示词内容入口。
 */
import { expect } from "@playwright/test";
import {
  clearSimilarityThresholds,
  closeDetail,
  closeSimilarResult,
  expectSimilarSourceThumbLoaded,
  gotoPromptsPage,
  indexBothSimilarityKinds,
  openImageDetail,
  openPromptDetail,
  openSimilarSearchFromImageDetail,
  openSimilarSearchFromPromptDetail,
  openSimilarSearchFromPromptRelatedImage,
  similarResultModal,
  similarityContentPair,
  test,
  uploadImageWithPrompt,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("提示词详情关联图右下角：以该图检索，结果页源为该图", async ({ page, app }) => {
  const { source, other } = similarityContentPair("F");
  await uploadImageWithPrompt(page, source, app.mockImagePath);
  await uploadImageWithPrompt(page, other, app.mockImagePath);
  await indexBothSimilarityKinds(page);

  await gotoPromptsPage(page);
  const detail = await openPromptDetail(page, source);
  // 右下角图标 hover 卡片才显示：helper 内先 hover 缩略图，再点第一张的入口
  const modal = await openSimilarSearchFromPromptRelatedImage(page, detail);
  // 源行显示所点图像的文件名（区别于内容入口的提示词内容）
  await expect(modal.getByText("e2e-upload.png").first()).toBeVisible();
  e2eLog.info("[step] 关联图入口：结果页源为该图像");

  await closeSimilarResult(page);
  await closeDetail(detail);
  await clearSimilarityThresholds(page);
});

// —— 源缩略图：每个入口打开的结果页，首行缩略图都要真的显示出来 ——
// 缩略图 URL 由各入口按自己那套规则给（图像详情套主页那份 thumbs；提示词源与关联图入口的图由结果页 / 卡片解析），
// 任一入口把磁盘路径直接塞给 `<img>` 都会表现为破图。本用例不关心实现，只要求「显示正常」。
test("结果页源缩略图：四个入口都显示正常", async ({ page, app }) => {
  const { source } = similarityContentPair("F");
  await uploadImageWithPrompt(page, source, app.mockImagePath);
  await indexBothSimilarityKinds(page);

  // ① 图像详情大图右下角（图像源）
  const imageDetail = await openImageDetail(page, source);
  await expectSimilarSourceThumbLoaded(await openSimilarSearchFromImageDetail(page, imageDetail));
  await closeSimilarResult(page);
  e2eLog.info("[step] 图像源（图像详情大图）：源缩略图正常");

  // ② 图像详情提示词内容右上角（提示词源：缩略图由结果页取关联首图）
  await imageDetail.getByRole("button", { name: "以提示词内容搜索相似项", exact: true }).click();
  await expect(similarResultModal(page)).toBeVisible({ timeout: 5_000 });
  await expectSimilarSourceThumbLoaded(similarResultModal(page));
  await closeSimilarResult(page);
  await closeDetail(imageDetail);
  e2eLog.info("[step] 提示词源（图像详情内容）：源缩略图正常");

  // ③ 提示词详情内容右上角（提示词源）
  await gotoPromptsPage(page);
  const promptDetail = await openPromptDetail(page, source);
  await expectSimilarSourceThumbLoaded(await openSimilarSearchFromPromptDetail(page, promptDetail));
  await closeSimilarResult(page);
  e2eLog.info("[step] 提示词源（提示词详情内容）：源缩略图正常");

  // ④ 提示词详情关联图右下角（图像源：缩略图来自关联图卡片，本用例只关联一张图；图标 hover 才显示）
  await expectSimilarSourceThumbLoaded(
    await openSimilarSearchFromPromptRelatedImage(page, promptDetail),
  );
  e2eLog.info("[step] 图像源（提示词详情关联图）：源缩略图正常");

  await closeSimilarResult(page);
  await closeDetail(promptDetail);
  await clearSimilarityThresholds(page);
});

test("图像详情提示词内容图标：以提示词内容检索", async ({ page, app }) => {
  const { source } = similarityContentPair("F");
  await uploadImageWithPrompt(page, source, app.mockImagePath);
  await indexBothSimilarityKinds(page);

  const detail = await openImageDetail(page, source);
  await detail.getByRole("button", { name: "以提示词内容搜索相似项", exact: true }).click();

  const modal = similarResultModal(page);
  await expect(modal).toBeVisible({ timeout: 5_000 });
  // 源行显示提示词内容（区别于大图入口的文件名）
  await expect(modal.getByText(source, { exact: true }).first()).toBeVisible();
  e2eLog.info("[step] 图像详情提示词内容入口：结果页源为提示词内容");

  await closeSimilarResult(page);
  await closeDetail(detail);
  await clearSimilarityThresholds(page);
});
