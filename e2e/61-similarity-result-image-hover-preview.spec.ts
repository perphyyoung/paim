/**
 * 相似度结果页左栏图像卡悬停原图预览：1s 延迟、原图解码、Esc 只关预览。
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
  similarResultCard,
  similarResultPane,
  similarityContentPair,
  test,
  uploadImageWithPrompt,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("相似结果页左栏图像卡：悬停 1s 显示原图，Esc 只关预览", async ({ page, app }) => {
  // 索引两域 + 两栏重查 + 1s 悬停延迟，接近默认 10s 预算；实测耗时仍需 15s 上限。
  test.setTimeout(15_000);
  const { source, other } = similarityContentPair("G");
  await uploadImageWithPrompt(page, source, app.mockImagePath);
  const target = await uploadImageWithPrompt(page, other, app.mockImagePath);
  await indexBothSimilarityKinds(page);

  const detail = await openImageDetail(page, source);
  const modal = await openSimilarSearchFromImageDetail(page, detail);
  const imagePane = similarResultPane(modal, "image");
  await lowerThresholdToZeroAndRequery(imagePane);

  const card = similarResultCard(imagePane, target.imageId);
  await expect(card).toBeVisible({ timeout: 5_000 });
  const preview = page.getByRole("figure", { name: "原图预览", exact: true });
  await card.hover();
  await page.waitForTimeout(700);
  await expect(preview, "悬停未满 1s 不应出现浮层").toBeHidden();
  await expect(preview, "悬停满 1s 应显示原图").toBeVisible({ timeout: 3_000 });
  const img = preview.getByRole("img");
  await expect
    .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 3_000 })
    .toBe(2);

  await page.keyboard.press("Escape");
  await expect(preview, "Esc 应先关预览").toBeHidden();
  await expect(modal, "Esc 不应连带关闭相似结果页").toBeVisible();
  e2eLog.info("[step] 左栏图像卡悬停原图与 Esc 关闭顺序已覆盖");

  await closeSimilarResult(page);
  await closeDetail(detail);
  await clearSimilarityThresholds(page);
});
