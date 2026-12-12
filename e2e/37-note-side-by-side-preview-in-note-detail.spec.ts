import { expect } from "@playwright/test";
import { gotoImagesPage, gotoNotesPage, openNoteSearch, test } from "./e2e-helpers";

/// 编辑态默认左右对照：左侧输入 Markdown，右侧实时预览；三态切换保持 textarea / 预览互斥。
test("笔记左右对照预览与自动保存", async ({ page }) => {
  await gotoNotesPage(page);
  await page.getByRole("button", { name: "新建笔记", exact: true }).click();

  const viewGroup = page.getByRole("group", { name: "编辑视图" });
  const editor = page.getByLabel("笔记内容", { exact: true });
  const preview = page.getByRole("region", { name: "Markdown 预览" });
  const titleInput = page.getByLabel("笔记标题", { exact: true });
  await expect(titleInput).toBeFocused();
  const statusBar = page
    .getByRole("region", { name: "笔记详情", exact: true })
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

  const contentArea = page.getByRole("group", { name: "正文区", exact: true });
  const contentBox = (await contentArea.boundingBox())!;
  expect(contentBox).not.toBeNull();

  await viewGroup.getByRole("button", { name: "预览", exact: true }).click();
  await expect(editor).toBeHidden();
  await expect(preview).toBeVisible();
  const previewBox = (await preview.boundingBox())!;
  expect(Math.abs(previewBox.x - contentBox.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(previewBox.y - contentBox.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(previewBox.width - contentBox.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(previewBox.height - contentBox.height)).toBeLessThanOrEqual(2);

  await viewGroup.getByRole("button", { name: "源码", exact: true }).click();
  await expect(editor).toBeVisible();
  await expect(preview).toBeHidden();
  const editorBox = (await editor.boundingBox())!;
  expect(Math.abs(editorBox.x - contentBox.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(editorBox.y - contentBox.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(editorBox.width - contentBox.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(editorBox.height - contentBox.height)).toBeLessThanOrEqual(2);

  await viewGroup.getByRole("button", { name: "分栏", exact: true }).click();
  await expect(editor).toBeVisible();
  await expect(preview).toBeVisible();
  const splitEditorBox = (await editor.boundingBox())!;
  const splitPreviewBox = (await preview.boundingBox())!;
  const halfWidth = contentBox.width / 2;
  expect(Math.abs(splitEditorBox.x - contentBox.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(splitEditorBox.y - contentBox.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(splitEditorBox.width - halfWidth)).toBeLessThanOrEqual(2);
  expect(Math.abs(splitEditorBox.height - contentBox.height)).toBeLessThanOrEqual(2);
  expect(Math.abs(splitPreviewBox.x - (contentBox.x + halfWidth))).toBeLessThanOrEqual(2);
  expect(Math.abs(splitPreviewBox.y - contentBox.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(splitPreviewBox.width - halfWidth)).toBeLessThanOrEqual(2);
  expect(Math.abs(splitPreviewBox.height - contentBox.height)).toBeLessThanOrEqual(2);
  expect(splitPreviewBox.x - (splitEditorBox.x + splitEditorBox.width)).toBeLessThanOrEqual(2);

  await expect(statusBar.getByText("已保存", { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "笔记详情", exact: true })
      .getByText("这一段应该出现在右侧。", {
        exact: true,
      }),
  ).toBeVisible();

  await expect(page.getByRole("button", { name: "编辑", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "保存", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "取消", exact: true })).toHaveCount(0);
  await expect(viewGroup.getByRole("button", { name: "分栏", exact: true })).toBeEnabled();
  const searchPanel = await openNoteSearch(page);
  await expect(searchPanel.getByLabel("搜索笔记", { exact: true })).toHaveAttribute(
    "placeholder",
    /最多显示 \d+ 处/,
  );
  // 打开搜索面板会自动展开最近搜索；Esc 先关这层浮层，再关 dialog
  const recentPanel = page.getByRole("group", { name: "最近搜索", exact: true });
  await expect(recentPanel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(recentPanel).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(searchPanel).toBeHidden();

  await gotoImagesPage(page);
  await gotoNotesPage(page);
  await expect(titleInput).toHaveValue("左右对照");
});
