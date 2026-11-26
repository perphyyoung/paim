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
  uploadImageWithPrompt,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

interface MemoDetailForAssert {
  memo: { content_md: string };
  images: { source_id: string }[];
  prompts: { source_id: string }[];
}

test("新建备忘录并引用图像与提示词", async ({ page, app }) => {
  const promptContent = `e2e 备忘录引用提示词 ${Date.now()}`;
  const { imageId, promptContent: createdPrompt } = await uploadImageWithPrompt(
    page,
    promptContent,
    app.mockImagePath,
  );
  const promptId = await findPromptIdByContent(page, createdPrompt);
  const fileName = path.basename(app.mockImagePath);
  e2eLog.info(`[step] 已准备图像 ${imageId} / 提示词 ${promptId}`);

  await gotoMemosPage(page);
  const title = `e2e 备忘录 ${Date.now()}`;
  await createMemoViaUI(page, title, "第一段正文");
  await expect(page.getByText(title, { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "添加引用", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "选择引用" });
  await expect(picker).toBeVisible();

  await picker.getByRole("button", { name: `选择图像 ${fileName}`, exact: true }).click();
  await picker.getByRole("button", { name: "提示词", exact: true }).click();
  await picker.getByRole("button", { name: `选择提示词 ${promptId}`, exact: true }).click();
  await picker.getByRole("button", { name: "插入引用", exact: true }).click();
  await expect(picker).toBeHidden();

  // 保存前的分栏预览必须把刚插入的图解析成可加载的原图（alt + asset src + 真实解码）。
  const previewImage = page
    .getByRole("region", { name: "Markdown 预览" })
    .getByRole("img", { name: fileName, exact: true });
  await expect(previewImage).toBeVisible();
  await expect(previewImage).toHaveAttribute("src", /asset\.localhost/);
  await expect
    .poll(() => previewImage.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBe(2);

  await expect(
    page.getByRole("status", { name: "自动保存状态" }).getByText("已保存", { exact: true }),
  ).toBeVisible();
  e2eLog.info("[step] 备忘录已自动保存（含两类引用）");

  await expect(page.getByRole("img", { name: fileName, exact: true })).toBeVisible();
  const promptCard = page.getByRole("article").filter({ hasText: promptContent });
  await expect(promptCard).toBeVisible();
  await expect(promptCard).toContainText(promptContent);
  const promptLink = page.getByRole("link", { name: promptId, exact: true });
  await expect(promptLink).toBeVisible();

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
  expect(detail.memo.content_md).toContain(`[[paim:image:${imageId}]]`);
  expect(detail.memo.content_md).toContain(`[[paim:prompt:${promptId}]]`);
  expect(detail.images.map((item) => item.source_id)).toContain(imageId);
  expect(detail.prompts.map((item) => item.source_id)).toContain(promptId);

  await page.getByRole("img", { name: fileName, exact: true }).click();
  const imageDetail = page.getByRole("dialog", { name: "图像详情" });
  await expect(imageDetail).toBeVisible();
  await closeDetail(imageDetail);

  await promptCard.click();
  const promptDetail = page.getByRole("dialog", { name: "提示词详情" });
  await expect(promptDetail).toBeVisible();
  await closeDetail(promptDetail);
});
