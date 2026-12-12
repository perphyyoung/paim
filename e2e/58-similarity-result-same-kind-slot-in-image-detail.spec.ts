/**
 * 相似度同类结果：图像原始详情点相似图像必须落嵌套图像槽，不能替换底部详情。
 */
import { expect } from "@playwright/test";
import {
  clearSimilarityThresholds,
  closeDetail,
  closeSimilarResult,
  indexBothSimilarityKinds,
  lowerThresholdToZeroAndRequery,
  openImageDetail,
  openSimilarSearchFromImageDetail,
  similarResultPane,
  similarityContentPair,
  test,
  uploadImageWithPrompt,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("图像原始详情点同类结果：相似图落槽（计数 2、底部不动），关槽后回到原始详情", async ({
  page,
  app,
}) => {
  test.setTimeout(15_000);
  const { source, other } = similarityContentPair("D");
  await uploadImageWithPrompt(page, source, app.mockImagePath);
  await uploadImageWithPrompt(page, other, app.mockImagePath);
  await indexBothSimilarityKinds(page);

  // 第 0 层：源图像详情（本用例全程不得被替换）
  await openImageDetail(page, source);
  const bottom = page.getByRole("dialog", { name: "图像详情" }).first();
  const srcBefore = await bottom.getByRole("img").first().getAttribute("src");
  await expect(bottom).toBeVisible();

  // 同类结果（左栏；同模态已排除源自身，只剩对照图）→ 落嵌套图像槽，而不是换底部
  const modal = await openSimilarSearchFromImageDetail(page, bottom);
  await lowerThresholdToZeroAndRequery(similarResultPane(modal, "image"));
  await similarResultPane(modal, "image").getByText("e2e-upload.png").first().click();
  await expect(page.getByRole("dialog", { name: "图像详情" })).toHaveCount(2, { timeout: 5_000 });
  await expect(page.getByRole("dialog", { name: "提示词详情" })).toHaveCount(0);
  // 底部仍是源图像：src 与跳转前完全一致
  await expect(bottom.getByRole("img").first()).toHaveAttribute("src", srcBefore ?? "");
  // 槽里是另一张（真的换上了内容，不是同实例空转）
  const nested = page.getByRole("dialog", { name: "图像详情" }).nth(1);
  await expect(nested.getByRole("img").first()).toHaveAttribute("src", /asset\.localhost/);
  await expect(nested.getByRole("img").first()).not.toHaveAttribute("src", srcBefore ?? "");
  e2eLog.info("[step] 第 0 层同类结果落槽：底部源图像未被替换");
  await expect(modal).toBeVisible(); // 结果页保留（点结果不再自动收起）

  // 自顶向下关：点结果开的详情叠在结果页**之上**（入栈更晚），先关它才够得到结果页
  await closeDetail(nested);
  await expect(modal).toBeVisible();
  await expect(page.getByRole("dialog", { name: "图像详情" })).toHaveCount(1);
  await expect(bottom.getByRole("img").first()).toHaveAttribute("src", srcBefore ?? "");
  await closeSimilarResult(page);
  await closeDetail(bottom);
  e2eLog.info("[step] 关详情与结果页后回到原始图像详情");
  await clearSimilarityThresholds(page);
});
