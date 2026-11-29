/**
 * 备忘录主页核心链路：新建 → 插入图像 / 提示词引用 → 保存 → 阅读态跳转对侧详情。
 * 引用以 Markdown 占位符存储，保存时由后端重建关系表；本用例同时直查库确认关系。
 */
import path from "node:path";
import { expect } from "@playwright/test";
import {
  closeDetail,
  createMemoViaUI,
  findPromptIdByContent,
  gotoMemosPage,
  invokeCommand,
  test,
  uploadImagesWithPrompt,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

interface MemoDetailForAssert {
  memo: { content_md: string };
  images: { source_id: string }[];
  prompts: { source_id: string }[];
}

test("新建备忘录并引用图像与提示词", async ({ page, app }) => {
  const promptContent = `e2e 备忘录引用提示词 ${Date.now()}`;
  const imagePaths = app.mockImagePaths.slice(0, 2);
  const fileNames = imagePaths.map((p) => path.basename(p));
  const { imageIds, promptContent: createdPrompt } = await uploadImagesWithPrompt(
    page,
    promptContent,
    imagePaths,
  );
  expect(imageIds, "应上传两张图像").toHaveLength(2);
  const promptId = await findPromptIdByContent(page, createdPrompt);
  e2eLog.info(`[step] 已准备两张图像 ${imageIds.join(" / ")} / 提示词 ${promptId}`);

  await gotoMemosPage(page);
  const title = `e2e 备忘录 ${Date.now()}`;
  await createMemoViaUI(page, title, "第一段正文");
  await expect(page.getByText(title, { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "添加引用", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "选择引用" });
  await expect(picker).toBeVisible();

  for (const fileName of fileNames) {
    await picker.getByRole("button", { name: `选择图像 ${fileName}`, exact: true }).click();
  }
  await picker.getByRole("button", { name: "提示词", exact: true }).click();
  await picker.getByRole("button", { name: `选择提示词 ${promptId}`, exact: true }).click();
  await picker.getByRole("button", { name: "插入引用", exact: true }).click();
  await expect(picker).toBeHidden();

  // 保存前的分栏预览必须把两张新图解析成可加载原图，并在同一行并排。
  const previewRegion = page.getByRole("region", { name: "Markdown 预览" });
  const previewImages = fileNames.map((fileName) =>
    previewRegion.getByRole("img", { name: fileName, exact: true }),
  );
  for (const previewImage of previewImages) {
    await expect(previewImage).toBeVisible();
    await expect(previewImage).toHaveAttribute("src", /asset\.localhost/);
    await expect
      .poll(() => previewImage.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBe(2);
  }
  const [firstPreviewBox, secondPreviewBox] = await Promise.all(
    previewImages.map((previewImage) => previewImage.boundingBox()),
  );
  expect(firstPreviewBox).not.toBeNull();
  expect(secondPreviewBox).not.toBeNull();
  expect(Math.abs(firstPreviewBox!.y - secondPreviewBox!.y)).toBeLessThan(8);
  expect(secondPreviewBox!.x).toBeGreaterThan(firstPreviewBox!.x + firstPreviewBox!.width);
  const previewBox = (await previewRegion.boundingBox())!;
  // scrollbar-gutter 占右侧不可见宽度；图像相对可见内容盒居中，而不是相对含槽的 bounding box。
  const previewClientWidth = await previewRegion.evaluate((el) => el.clientWidth);
  const imagesCenter = (firstPreviewBox!.x + secondPreviewBox!.x + secondPreviewBox!.width) / 2;
  expect(Math.abs(imagesCenter - (previewBox.x + previewClientWidth / 2))).toBeLessThanOrEqual(2);
  expect(secondPreviewBox!.x - (firstPreviewBox!.x + firstPreviewBox!.width)).toBeLessThanOrEqual(
    8,
  );

  await expect(
    page.getByRole("status", { name: "自动保存状态" }).getByText("已保存", { exact: true }),
  ).toBeVisible();
  e2eLog.info("[step] 备忘录已自动保存（含两类引用）");

  const detailPane = page.getByRole("region", { name: "备忘录详情", exact: true });
  const memoList = page.getByRole("complementary", { name: "备忘录列表", exact: true });
  const memoRow = memoList.getByRole("listitem").filter({ hasText: title });
  await expect(
    memoRow.getByRole("checkbox", { name: `选择备忘录 ${title}`, exact: true }),
  ).toHaveCount(1);
  await expect(memoRow.getByAltText("", { exact: true })).toBeVisible();
  await expect(memoRow.getByText(title, { exact: true })).toBeVisible();
  await expect(memoRow.getByText("第一段正文", { exact: true })).toHaveCount(0);
  await expect(memoRow.getByText(/图像 \d+ · 提示词 \d+/)).toHaveCount(0);
  await expect(
    memoRow.getByText(/\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4}/),
  ).toHaveCount(0);
  await detailPane.getByRole("button", { name: "收藏", exact: true }).click();
  await expect(memoRow.getByRole("img", { name: "已收藏", exact: true })).toBeVisible();

  const detailMeta = detailPane.getByRole("note", { name: "备忘录信息", exact: true });
  await expect(detailMeta).toContainText("图像 2 · 提示词 1");
  await expect(detailMeta).toHaveText(/图像 2 · 提示词 1 · .*\d/);
  e2eLog.info("[step] 列表项只留复选框/首图/标题/星标，统计与时间移到备忘录详情状态栏");

  const savedImages = fileNames.map((fileName) =>
    page.getByRole("img", { name: fileName, exact: true }),
  );
  for (const savedImage of savedImages) await expect(savedImage).toBeVisible();
  const promptCard = page.getByRole("article").filter({ hasText: promptContent });
  await expect(promptCard).toBeVisible();
  await expect(promptCard).toContainText(promptContent);
  await expect(page.getByRole("link", { name: promptId, exact: true })).toHaveCount(0);

  // 同一行的两张图共用一个高度：调整任意一张，两张必须等高且占位符都写入 ?h=240。
  const resizeButton = page.getByRole("button", {
    name: `调整图像高度：${fileNames[0]}`,
    exact: true,
  });
  await expect(resizeButton).toHaveCSS("opacity", "0");
  await savedImages[0].hover();
  await expect(resizeButton).toHaveCSS("opacity", "1");
  await resizeButton.click();
  const heightPanel = page.getByRole("group", { name: "图像高度" });
  await expect(heightPanel).toBeVisible();
  await page.getByRole("slider", { name: "图像高度" }).evaluate((el) => {
    const input = el as HTMLInputElement;
    input.value = "240";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  for (const savedImage of savedImages) await expect(savedImage).toHaveCSS("height", "240px");
  await page.getByRole("button", { name: "关闭图像高度面板", exact: true }).click();

  await expect
    .poll(async () => {
      const ids = await invokeCommand<string[]>(page, "list_memo_ids", {
        query: {
          offset: 0,
          limit: 10,
          search: title,
          search_mode: "Substring",
          sort: "updatedAt",
          desc: true,
        },
      });
      const memo = await invokeCommand<MemoDetailForAssert>(page, "get_memo", { id: ids[0] });
      return (memo.memo.content_md.match(/\[\[paim:image:[A-Za-z0-9_]+\?h=240\]\]/g) ?? []).length;
    })
    .toBe(2);

  const memoIds = await invokeCommand<string[]>(page, "list_memo_ids", {
    query: {
      offset: 0,
      limit: 10,
      search: title,
      search_mode: "Substring",
      sort: "updatedAt",
      desc: true,
    },
  });
  expect(memoIds.length, "库内应只有一条目标备忘录").toBe(1);
  const detail = await invokeCommand<MemoDetailForAssert>(page, "get_memo", { id: memoIds[0] });
  for (const imageId of imageIds) {
    expect(detail.memo.content_md).toContain(imageId);
    expect(detail.images.map((item) => item.source_id)).toContain(imageId);
  }
  expect(
    (detail.memo.content_md.match(/\[\[paim:image:[A-Za-z0-9_]+\?h=240\]\]/g) ?? []).length,
  ).toBe(2);
  expect(detail.memo.content_md).toContain(`[[paim:prompt:${promptId}]]`);
  expect(detail.prompts.map((item) => item.source_id)).toContain(promptId);

  await savedImages[0].click();
  await expect(page.getByRole("dialog", { name: "图像详情" })).toHaveCount(0);

  await promptCard.getByText(promptContent, { exact: true }).click();
  await expect(page.getByRole("dialog", { name: "提示词详情" })).toHaveCount(0);

  const imageOpen = page.getByRole("button", {
    name: `在图像详情页打开：${fileNames[0]}`,
    exact: true,
  });
  await expect(
    page.getByRole("button", { name: `在图像详情页打开：${fileNames[1]}`, exact: true }),
  ).toHaveCount(1);
  await expect(imageOpen).toHaveCSS("opacity", "0");
  await savedImages[0].hover();
  await expect(imageOpen).toHaveCSS("opacity", "1");
  const imageBox = await savedImages[0].boundingBox();
  const imageOpenBox = await imageOpen.boundingBox();
  expect(imageBox).not.toBeNull();
  expect(imageOpenBox).not.toBeNull();
  expect(imageOpenBox!.x).toBeGreaterThan(imageBox!.x + imageBox!.width - 64);
  expect(imageOpenBox!.y).toBeLessThan(imageBox!.y + 64);
  await imageOpen.click();
  const imageDetail = page.getByRole("dialog", { name: "图像详情" });
  await expect(imageDetail).toBeVisible();
  await closeDetail(imageDetail);

  const promptOpen = page.getByRole("button", {
    name: `在提示词详情页打开：${promptId}`,
    exact: true,
  });
  await expect(promptOpen).toHaveCSS("opacity", "0");
  await promptCard.hover();
  await expect(promptOpen).toHaveCSS("opacity", "1");
  await promptOpen.click();
  const promptDetail = page.getByRole("dialog", { name: "提示词详情" });
  await expect(promptDetail).toBeVisible();
  await closeDetail(promptDetail);
});
