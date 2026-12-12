/**
 * 相似度同类结果：提示词原始详情点相似提示词必须落嵌套提示词槽，不能替换底部详情。
 */
import { expect } from "@playwright/test";
import {
  clearSimilarityThresholds,
  closeDetail,
  closeSimilarResult,
  gotoPromptsPage,
  indexBothSimilarityKinds,
  lowerThresholdToZeroAndRequery,
  openPromptDetail,
  openSimilarSearchFromPromptDetail,
  similarResultPane,
  similarityContentPair,
  test,
  uploadImageWithPrompt,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("提示词原始详情点同类结果：相似提示词落槽（计数 2、底部不动），关槽后回到原始详情", async ({
  page,
  app,
}) => {
  test.setTimeout(15_000);
  const { source, other } = similarityContentPair("E");
  await uploadImageWithPrompt(page, source, app.mockImagePath);
  await uploadImageWithPrompt(page, other, app.mockImagePath);
  await indexBothSimilarityKinds(page);

  // 第 0 层：源提示词详情
  await gotoPromptsPage(page);
  await openPromptDetail(page, source);
  const bottom = page.getByRole("dialog", { name: "提示词详情" }).first();
  await expect(bottom).toBeVisible();
  await expect(bottom.getByText(source, { exact: true }).first()).toBeVisible();

  // 同类结果（右栏；已排除源自身，只剩另一条）→ 落嵌套提示词槽
  const modal = await openSimilarSearchFromPromptDetail(page, bottom);
  await lowerThresholdToZeroAndRequery(similarResultPane(modal, "prompt"));
  await similarResultPane(modal, "prompt").getByText(other, { exact: true }).click();
  await expect(page.getByRole("dialog", { name: "提示词详情" })).toHaveCount(2, { timeout: 5_000 });
  await expect(page.getByRole("dialog", { name: "图像详情" })).toHaveCount(0);
  // 底部仍是源提示词：另一条只出现在上层槽
  await expect(bottom.getByText(source, { exact: true }).first()).toBeVisible();
  const nested = page.getByRole("dialog", { name: "提示词详情" }).nth(1);
  await expect(nested.getByText(other, { exact: true }).first()).toBeVisible();
  e2eLog.info("[step] 第 0 层同类结果落槽：底部源提示词未被替换");
  await expect(modal).toBeVisible(); // 结果页保留（点结果不再自动收起）

  // 自顶向下关：点结果开的详情叠在结果页**之上**（入栈更晚），先关它才够得到结果页
  await closeDetail(nested);
  await expect(modal).toBeVisible();
  await expect(page.getByRole("dialog", { name: "提示词详情" })).toHaveCount(1);
  await expect(bottom.getByText(source, { exact: true }).first()).toBeVisible();
  await closeSimilarResult(page);
  await closeDetail(bottom);
  e2eLog.info("[step] 关详情与结果页后回到原始提示词详情");
  await clearSimilarityThresholds(page);
});
