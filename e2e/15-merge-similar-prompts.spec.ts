/**
 * 相似提示词合并的 e2e（CDP 连真实应用 + 真实数据库）。
 *
 * 入口：相似搜索**源为提示词**时，右栏提示词结果卡片右上角的「合并提示词」图标。
 * 合并弹窗：两侧原文词级 diff（独有部分红底）、合并内容预填公共部分、
 * 关联图像取并集（mock 图每次写入颜色随机 → 两条提示词各关联一张，共 2 张；
 * 重复图像的去重路径由 Rust 单测覆盖）。
 * 确认后：新建一条、原两条软删进回收站、全部详情收起回提示词主页。
 *
 * 另钉一条负向：源为图像时，提示词结果卡上的合并图标**存在但禁用**（跨模态结果不允许就地合并）。
 *
 * 另钉两条多行原文：
 * - 两侧段拼接逐字等于入库内容（`innerText` 也要一致：硬换行不得被 button 吞掉）；
 * - 可点击红段不跨硬换行，点第一行末尾段只插该行（曾经的「点一次插两行」）。
 *
 * 向量同样来自假 embedding（PAIM_EMBEDDING_MOCK=1），阈值显式降到 0，与 11 号 spec 同口径。
 */
import { expect, type Locator, type Page } from "@playwright/test";
import {
  clearSimilarityThresholds,
  closeSimilaritySettings,
  expectToastAndDismiss,
  findPromptIdByContent,
  getPromptRelatedImages,
  gotoPromptsPage,
  indexBothSimilarityKinds,
  invokeCommand,
  listPrompts,
  lowerThresholdToZeroAndRequery,
  openImageDetail,
  openPromptDetail,
  openSimilarSearchFromImageDetail,
  openSimilarSearchFromPromptDetail,
  runSimilarityIndex,
  seedPrompts,
  similarResultCard,
  similarResultPane,
  test,
  uploadImageWithPrompt,
  type PromptLite,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

function makePair(tag: string): { source: string; other: string } {
  const stamp = Date.now();
  return {
    source: `e2e merge ${tag} alpha solo dress ${stamp}`,
    other: `e2e merge ${tag} beta solo dress ${stamp}`,
  };
}

/// 多行原文对（同 tmp-p.md 结构）；唯一后缀绕开内容重名校验
function makeMultilinePair(): { p1: string; p2: string } {
  const stamp = Date.now();
  return {
    p1: `mini\\(ttp\\), (8k, RAW photo, best quality, masterpiece:1.2), miniature, \ncyber city, lightning, round glass ball e2e${stamp}`,
    p2: `1girl, solo, 20yo, fishnet crop top e2e${stamp}\nembedding:ulzzang-6500,`,
  };
}

/// 两条纯文本提示词（无图）→ 只建提示词索引 → 相似结果点合并图标 → 打开合并弹窗
async function openMergeDialogForPrompts(page: Page, p1: string, p2: string): Promise<Locator> {
  await seedPrompts(page, [p1, p2]);
  await gotoPromptsPage(page);
  await runSimilarityIndex(page, "prompt");
  await closeSimilaritySettings(page);

  const detail = await openPromptDetail(page, p1);
  const modal = await openSimilarSearchFromPromptDetail(page, detail);
  const promptPane = similarResultPane(modal, "prompt");
  await lowerThresholdToZeroAndRequery(promptPane);
  await expect(promptPane.getByText(p2, { exact: true })).toBeVisible({ timeout: 5_000 });

  // 图标在卡片右上角：按卡片 id scope（主页上同 id 的卡片也在 DOM 里 → 必须限定在结果页该栏）
  const p2Id = await findPromptIdByContent(page, p2);
  await similarResultCard(promptPane, p2Id)
    .getByRole("button", { name: "合并提示词", exact: true })
    .click();

  const mergeDialog = page.getByRole("dialog", { name: "合并提示词" });
  await expect(mergeDialog).toBeVisible({ timeout: 3_000 });
  return mergeDialog;
}

test("提示词源：点结果卡合并图标 → 新条承接共享图像，原两条进回收站并回到主页", async ({
  page,
  app,
}) => {
  const { source, other } = makePair("A");
  // mock 图每次写入颜色随机：两条提示词各关联一张不同的图（并集 2、重复 0）
  const up1 = await uploadImageWithPrompt(page, source, app.mockImagePath);
  const up2 = await uploadImageWithPrompt(page, other, app.mockImagePath);
  expect(up1.imageId).not.toBe(up2.imageId);
  await indexBothSimilarityKinds(page);

  await gotoPromptsPage(page);
  const before = await listPrompts(page);
  const sourceId = before.find((p) => p.content === source)?.id;
  const otherId = before.find((p) => p.content === other)?.id;
  expect(sourceId && otherId, "两条前置提示词都应在库").toBeTruthy();

  const detail = await openPromptDetail(page, source);
  const modal = await openSimilarSearchFromPromptDetail(page, detail);
  const promptPane = similarResultPane(modal, "prompt");
  await lowerThresholdToZeroAndRequery(promptPane);
  await expect(promptPane.getByText(other, { exact: true })).toBeVisible({ timeout: 5_000 });

  // 另一条结果卡右上角的合并图标（按卡片 id scope：主页上同 id 的卡片也在 DOM 里）
  await similarResultCard(promptPane, otherId!)
    .getByRole("button", { name: "合并提示词", exact: true })
    .click();
  e2eLog.info("[step] 结果卡右上角图标 → 合并提示词");

  // 合并弹窗
  const mergeDialog = page.getByRole("dialog", { name: "合并提示词" });
  await expect(mergeDialog).toBeVisible({ timeout: 3_000 });
  // 源区一行三列：左右正方形缩略图，中间两条原文垂直排列（各是命名 region，独有词为可点击红段）
  const source1Region = mergeDialog.getByRole("region", { name: "源提示词1 原文" });
  const source2Region = mergeDialog.getByRole("region", { name: "源提示词2 原文" });
  await expect(source1Region.getByText("solo dress")).toBeVisible();
  const alphaBtn = source1Region.getByRole("button", { name: "alpha" });
  const betaBtn = source2Region.getByRole("button", { name: "beta" });
  await expect(alphaBtn).toBeVisible();
  await expect(betaBtn).toBeVisible();
  await expect(mergeDialog.getByRole("img", { name: "源提示词1 的首图缩略图" })).toBeVisible();
  await expect(mergeDialog.getByRole("img", { name: "源提示词2 的首图缩略图" })).toBeVisible();
  await expect(mergeDialog.getByRole("separator", { name: "源提示词区域高度" })).toBeVisible();

  // hover 缩略图：浮出原图（按 image id 取，解码后指向 images/ 而非 thumbnails/）；
  // naturalWidth>0 实证统一正斜杠后的 asset URL 在 Windows 上真实可加载；移走后消失
  const thumb1 = mergeDialog.getByRole("img", { name: "源提示词1 的首图缩略图" });
  await thumb1.hover();
  const original1 = page.getByRole("img", { name: "源提示词1 原图预览" });
  await expect(original1).toBeVisible({ timeout: 5_000 });
  await expect
    .poll(async () => original1.evaluate((el) => (el as HTMLImageElement).naturalWidth), {
      timeout: 5_000,
    })
    .toBeGreaterThan(0);
  const originalSrc = decodeURIComponent((await original1.getAttribute("src")) ?? "");
  expect(originalSrc).toMatch(/[\\/]images[\\/]/);
  expect(originalSrc).not.toContain("thumbnail");
  await mergeDialog.hover({ position: { x: 10, y: 10 } });
  await expect(original1).toBeHidden();
  // 目标提示词预填了公共部分（非空）；关联图像并集计数
  const contentBox = mergeDialog.getByRole("textbox", { name: "目标提示词" });
  await expect(contentBox).not.toHaveValue("");
  await expect(mergeDialog.getByText(/共\s*2\s*张/)).toBeVisible();
  await expect(mergeDialog.getByText(/重复\s*0\s*张去重/)).toBeVisible();
  e2eLog.info("[step] 合并弹窗：差异标红可点、公共预填、图像并集计数正确");

  // 点击上方红段插到光标处（字母间自动补空格），且公共内容不丢
  // 把光标放到公共前缀 "e2e merge A" 之后（11 个字符），插入点确定
  await contentBox.click();
  await contentBox.press("Home");
  for (let i = 0; i < 11; i++) await contentBox.press("ArrowRight");
  await betaBtn.click();
  await expect(contentBox).toHaveValue(/^e2e merge A beta  solo dress/);
  await alphaBtn.click(); // 连续插入：焦点回到 textarea、光标在 beta 之后
  await expect(contentBox).toHaveValue(/^e2e merge A beta alpha  solo dress/);
  e2eLog.info("[step] 顶部红段按光标位置依次插入，自动补空格");

  const mergedContent = await contentBox.inputValue();
  await mergeDialog.getByRole("button", { name: "合并", exact: true }).click();

  // 两侧都已索引：合并前的警告确认，确认按钮为琥珀警告色
  const confirm = page.getByRole("dialog", { name: "确认合并", exact: true });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByText("手动增量索引")).toBeVisible();
  await expect(confirm.getByRole("button", { name: "合并", exact: true })).toHaveClass(
    /bg-amber-500/,
  );
  await confirm.getByRole("button", { name: "取消", exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(mergeDialog).toBeVisible();

  await mergeDialog.getByRole("button", { name: "合并", exact: true }).click();
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "合并", exact: true }).click();

  // 全部弹窗收起、toast 反馈
  await expectToastAndDismiss(page, "已合并为 1 条提示词");
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 5_000 });
  e2eLog.info("[step] 合并完成，回到提示词主页");

  // 数据核对：原两条不在活动列表、在回收站；新条承接同一张关联图像
  const active = await listPrompts(page);
  expect(active.some((p) => p.id === sourceId)).toBe(false);
  expect(active.some((p) => p.id === otherId)).toBe(false);
  const trashed = await invokeCommand<PromptLite[]>(page, "list_trashed_prompts");
  expect(trashed.some((p) => p.id === sourceId)).toBe(true);
  expect(trashed.some((p) => p.id === otherId)).toBe(true);
  const created = active.find((p) => p.content === mergedContent);
  expect(created, "新提示词应以预填的公共内容落库").toBeTruthy();
  const related = await getPromptRelatedImages(page, created!.id);
  expect(related.map((i) => i.id).sort()).toEqual([up1.imageId, up2.imageId].sort());
  e2eLog.info("[step] 原两条在回收站，新条承接两侧图像并集");

  await clearSimilarityThresholds(page);
});

test("图像源：提示词结果卡的合并图标存在但禁用（仅提示词源可合并）", async ({ page, app }) => {
  const { source, other } = makePair("B");
  await uploadImageWithPrompt(page, source, app.mockImagePath);
  await uploadImageWithPrompt(page, other, app.mockImagePath);
  await indexBothSimilarityKinds(page);

  const detail = await openImageDetail(page, source);
  const modal = await openSimilarSearchFromImageDetail(page, detail);
  const promptPane = similarResultPane(modal, "prompt");
  await lowerThresholdToZeroAndRequery(promptPane);
  await expect(promptPane.getByText(other, { exact: true })).toBeVisible({ timeout: 5_000 });

  // 图标渲染但禁用：跨模态结果不允许就地合并
  const otherId = await findPromptIdByContent(page, other);
  const mergeBtn = similarResultCard(promptPane, otherId).getByRole("button", {
    name: "合并提示词",
    exact: true,
  });
  await expect(mergeBtn).toBeVisible();
  await expect(mergeBtn).toBeDisabled();
  await expect(mergeBtn).toHaveAttribute("title", "仅提示词源可合并");
  await expect(page.getByRole("dialog", { name: "合并提示词" })).toHaveCount(0);
  e2eLog.info("[step] 图像源：合并图标存在但禁用，不弹合并弹窗");

  await clearSimilarityThresholds(page);
});

test("多行原文：源提示词1 逐字含换行渲染，可点击段不跨行", async ({ page }) => {
  const { p1, p2 } = makeMultilinePair();
  const mergeDialog = await openMergeDialogForPrompts(page, p1, p2);
  const source1 = mergeDialog.getByRole("region", { name: "源提示词1 原文" });

  // DOM 文本无损（diff 段拼接 == 原文）
  await expect.poll(() => source1.evaluate((el) => el.textContent), { timeout: 5_000 }).toBe(p1);

  // 渲染文本保留硬换行：button 吞换行时 innerText 会与入库内容不一致
  await expect
    .poll(() => source1.evaluate((el) => (el as HTMLElement).innerText), { timeout: 5_000 })
    .toBe(p1);
  e2eLog.info("[step] 源提示词1 渲染完整（含换行）");

  // 可点击段不得跨硬换行（跨行 = 点一次塞进两行）；按钮可访问名是段文本，按 title 定位
  const crossing = await source1
    .getByTitle("插入到光标处", { exact: true })
    .evaluateAll((nodes) => nodes.filter((n) => (n.textContent ?? "").includes("\n")).length);
  expect(crossing, "存在跨硬换行的可点击段，点一次会插入多段").toBe(0);

  await clearSimilarityThresholds(page);
});

test("多行原文：点击第一行末尾段落只插入该行，不连带下一行", async ({ page }) => {
  const { p1, p2 } = makeMultilinePair();
  const mergeDialog = await openMergeDialogForPrompts(page, p1, p2);
  const source1 = mergeDialog.getByRole("region", { name: "源提示词1 原文" });
  const contentBox = mergeDialog.getByRole("textbox", { name: "目标提示词" });

  const firstLineBtn = source1.getByTitle("插入到光标处", { exact: true }).filter({
    hasText: "miniature",
  });
  await expect(firstLineBtn.first()).toBeVisible({ timeout: 5_000 });

  await contentBox.click();
  await contentBox.press("Control+A");
  await contentBox.press("Delete");
  await firstLineBtn.first().click();

  const value = await contentBox.inputValue();
  expect(value).toContain("miniature");
  // 一次点击只塞一段：不得把硬换行和下一行的 cyber city 一起带进来
  expect(value, "插入段不得含硬换行（跨行段会一次插入两行）").not.toContain("\n");
  expect(value, "只点了第一行，不应连带下一行").not.toContain("cyber");
  e2eLog.info("[step] 多行红段按行插入，不跨行");

  await clearSimilarityThresholds(page);
});
