/**
 * 相似度结果页的嵌套详情槽位 e2e。
 * 原始详情永不被替换；嵌套的图像 / 提示词各最多一个，同类只替换本层。
 * 结果页是页面级单例：就地换源、不随宿主详情被替换而销毁、只能显式关闭。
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
  openSimilarSearchFromPromptDetail,
  similarResultModal,
  similarResultPane,
  similarityContentPair,
  test,
  uploadImageWithPrompt,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("嵌套详情内的搜索：图标可见 + 结果落在本层槽位（底部详情不动、同类只替换不叠加）", async ({
  page,
  app,
}) => {
  // 步骤多（两层嵌套 + 三次搜索 + 逐层关闭），放宽到 15s
  test.setTimeout(15_000);
  const { source, other } = similarityContentPair("C");
  await uploadImageWithPrompt(page, source, app.mockImagePath);
  await uploadImageWithPrompt(page, other, app.mockImagePath);
  await indexBothSimilarityKinds(page);

  // 第 0 层：源图像的详情（本用例全程不得被替换）
  await openImageDetail(page, source);
  // 图像详情可能有多层，`.first()` = DOM 顺序在最前的那层 = 底部原始详情（后开的嵌套层在其后）
  const bottom = page.getByRole("dialog", { name: "图像详情" }).first();
  await expect(bottom).toBeVisible();

  // 第 1 层：跨类结果（提示词）→ 嵌套提示词详情；结果页保留在其下（页面级单例）
  const modal = await openSimilarSearchFromImageDetail(page, bottom);
  await lowerThresholdToZeroAndRequery(similarResultPane(modal, "prompt"));
  await similarResultPane(modal, "prompt").getByText(other, { exact: true }).click();
  const nestedPrompt = page.getByRole("dialog", { name: "提示词详情" });
  await expect(nestedPrompt).toBeVisible({ timeout: 5_000 });
  await expect(modal).toBeVisible();
  e2eLog.info("[step] 第 1 层：嵌套提示词详情已打开（结果页保留在下面）");

  // ① 嵌套层的内容入口图标必须能用。
  //    再搜一次只**就地换源**（结果页是单例，不叠加第二个实例）
  await openSimilarSearchFromPromptDetail(page, nestedPrompt);
  await expect(similarResultModal(page)).toHaveCount(1);
  e2eLog.info("[step] 嵌套提示词详情的内容图标可用（结果页就地换源，仍只有一个）");

  // ② 跨类结果（图像）→ 落在本层自己的嵌套图像槽：底部与第 1 层都保留（层数 2 + 1）
  await lowerThresholdToZeroAndRequery(similarResultPane(modal, "image"));
  await similarResultPane(modal, "image").getByText("e2e-upload.png").first().click();
  await expect(page.getByRole("dialog", { name: "图像详情" })).toHaveCount(2); // 底部 + 本层
  await expect(page.getByRole("dialog", { name: "提示词详情" })).toHaveCount(1); // 第 1 层仍在
  await expect(modal).toBeVisible();
  e2eLog.info("[step] 第 2 层：跨类结果落在本层槽位（底部详情未动、第 1 层保留）");

  // ③ 第 2 层里再搜同类（图像）→ 替换本层，不叠加第 3 个图像详情
  const nestedImage = page.getByRole("dialog", { name: "图像详情" }).nth(1);
  const srcBefore = await nestedImage.getByRole("img").first().getAttribute("src");
  await openSimilarSearchFromImageDetail(page, nestedImage);
  await lowerThresholdToZeroAndRequery(similarResultPane(modal, "image"));
  await similarResultPane(modal, "image").getByText("e2e-upload.png").first().click();
  await expect(page.getByRole("dialog", { name: "图像详情" })).toHaveCount(2); // 仍是 2：替换而非叠加
  await expect(page.getByRole("dialog", { name: "提示词详情" })).toHaveCount(1);
  // 换槽必须**真的换上新内容**：详情快照按 id 固定（`useDetailSnapshot`），复用同一实例时会停在旧 id →
  // 大图分支无 src、落到「无图像」（修复前的表现）
  await expect(nestedImage.getByText("无图像")).toBeHidden();
  await expect(nestedImage.getByRole("img").first()).toHaveAttribute("src", /asset\.localhost/);
  await expect(nestedImage.getByRole("img").first()).not.toHaveAttribute("src", srcBefore ?? "");
  e2eLog.info("[step] 同类结果只替换本层槽位（层数不变，且新图已渲染）");

  // ④ 嵌套图像里点**提示词**结果 → 替换「嵌套提示词槽」（槽是独立的：图像槽不被牵连，层数不变）
  await openSimilarSearchFromImageDetail(page, nestedImage);
  await lowerThresholdToZeroAndRequery(similarResultPane(modal, "prompt"));
  await similarResultPane(modal, "prompt").getByText(source, { exact: true }).click();
  await expect(page.getByRole("dialog", { name: "提示词详情" })).toHaveCount(1); // 仍是那一个槽
  await expect(page.getByRole("dialog", { name: "图像详情" })).toHaveCount(2); // 底部 + 嵌套图像槽（未被牵连）
  await expect(nestedPrompt.getByText(source, { exact: true }).first()).toBeVisible(); // 内容已换成 source
  e2eLog.info("[step] 跨类结果替换提示词槽（内容换新，各槽互不牵连）");

  // ⑤ 自顶向下关：关闭顺序 = 叠放顺序（提示词槽 → 结果页 → 图像槽 → 底部）——
  // 槽位是叠放的，下层弹窗的关闭钮会被上层遮罩拦下；而结果页**只能显式关闭**（跳转不自动收起），
  // 它就压在图像槽之上，这里正是它要显式关掉、否则关不到下层的那一步
  await closeDetail(nestedPrompt); // 最上：提示词槽
  await closeSimilarResult(page); // 其次：结果页
  await closeDetail(page.getByRole("dialog", { name: "图像详情" }).nth(1)); // 再次：图像槽
  await expect(bottom.getByText(source, { exact: true }).first()).toBeVisible();
  await closeDetail(bottom);
  e2eLog.info("[step] 逐层关闭后，底部详情仍是源图像详情");
  await clearSimilarityThresholds(page);
});
