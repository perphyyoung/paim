import { expect } from "@playwright/test";
import { gotoImagesPage, gotoMemosPage, test } from "./e2e-helpers";

/// 编辑态默认左右对照：左侧输入 Markdown，右侧实时预览；三态切换保持 textarea / 预览互斥。
test("备忘录左右对照预览与自动保存", async ({ page }) => {
  await gotoMemosPage(page);
  await page
    .getByRole("toolbar", { name: "备忘录工具栏" })
    .getByRole("button", { name: "新建备忘录", exact: true })
    .click();

  const viewGroup = page.getByRole("group", { name: "编辑视图" });
  const editor = page.getByLabel("备忘录内容", { exact: true });
  const preview = page.getByRole("region", { name: "Markdown 预览" });
  const titleInput = page.getByLabel("备忘录标题", { exact: true });
  const statusBar = page
    .getByRole("region", { name: "备忘录详情", exact: true })
    .locator("footer")
    .getByRole("status", { name: "自动保存状态" });

  await expect(editor).toBeVisible();
  await expect(preview).toBeVisible();
  await expect(statusBar).toBeVisible();

  await editor.fill("## 对照\n\n这一段应该出现在右侧。");
  await expect(statusBar.getByText("标题不能为空", { exact: true })).toBeVisible();
  await expect(titleInput).toHaveAttribute("aria-invalid", "true");
  await expect(preview.getByText("对照", { exact: true })).toBeVisible();
  await expect(preview.getByText("这一段应该出现在右侧。", { exact: true })).toBeVisible();

  await titleInput.fill("左右对照");
  await expect(titleInput).toHaveAttribute("aria-invalid", "false");

  const detailRegion = page.getByRole("region", { name: "备忘录详情", exact: true });
  const detailBox = await detailRegion.boundingBox();
  expect(detailBox).not.toBeNull();

  await viewGroup.getByRole("button", { name: "预览", exact: true }).click();
  await expect(editor).toBeHidden();
  await expect(preview).toBeVisible();
  const previewBox = await preview.boundingBox();
  expect(previewBox).not.toBeNull();
  expect(previewBox!.width).toBeGreaterThan(detailBox!.width - 80);
  expect(previewBox!.height).toBeGreaterThanOrEqual(detailBox!.height - 120);

  await viewGroup.getByRole("button", { name: "源码", exact: true }).click();
  await expect(editor).toBeVisible();
  await expect(preview).toBeHidden();
  const editorBox = await editor.boundingBox();
  expect(editorBox).not.toBeNull();
  expect(editorBox!.width).toBeGreaterThan(detailBox!.width - 80);
  expect(editorBox!.height).toBeGreaterThanOrEqual(detailBox!.height - 120);

  await viewGroup.getByRole("button", { name: "分栏", exact: true }).click();
  await expect(editor).toBeVisible();
  await expect(preview).toBeVisible();

  await expect(statusBar.getByText("已保存", { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "备忘录详情", exact: true })
      .getByText("这一段应该出现在右侧。", {
        exact: true,
      }),
  ).toBeVisible();

  await expect(page.getByRole("button", { name: "编辑", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "保存", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "取消", exact: true })).toHaveCount(0);
  await expect(viewGroup.getByRole("button", { name: "分栏", exact: true })).toBeEnabled();
  await expect(page.getByLabel("搜索备忘录", { exact: true })).toHaveAttribute(
    "placeholder",
    /共 \d+ 条/,
  );

  await gotoImagesPage(page);
  await gotoMemosPage(page);
  await expect(titleInput).toHaveValue("左右对照");
});
