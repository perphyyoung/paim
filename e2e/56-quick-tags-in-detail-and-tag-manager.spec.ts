/**
 * 快捷标签：普通标签的快捷入口。
 * 标签管理弹窗只允许从其他组拖入，详情页只显示添加按钮，不提供修改入口。
 */
import { expect, type Page } from "@playwright/test";
import {
  closeDetail,
  createPromptViaDialog,
  expectToastAndDismiss,
  findPromptIdByContent,
  getItemTagNames,
  gotoImagesPage,
  gotoPromptsPage,
  openImageDetail,
  openPromptDetail,
  test,
  uploadImageWithPrompt,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

async function clearQuickTags(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.removeItem("paim.quickTags.image");
    localStorage.removeItem("paim.quickTags.prompt");
  });
  await page.reload();
}

async function createTagViaManager(
  page: Page,
  manager: ReturnType<typeof page.getByRole>,
  tag: string,
) {
  await manager.getByRole("button", { name: "+ 新建标签", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "新建标签", exact: true });
  await dlg.getByPlaceholder("请输入名称…", { exact: true }).fill(tag);
  await dlg.getByRole("button", { name: "确定", exact: true }).click();
  await expectToastAndDismiss(page, `已新建标签「${tag}」`);
}

async function dragToQuick(page: Page, manager: ReturnType<typeof page.getByRole>, tag: string) {
  const source = manager.getByText(tag, { exact: true }).first();
  const target = manager.getByRole("group", { name: "快捷标签", exact: true });
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error(`拖拽源或目标不可见：${tag}`);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
}

test("快捷标签移除需确认：取消与 Esc 保留，确认后移除", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("paim.quickTags.prompt", JSON.stringify(["e2e-confirm-quick"]));
  });
  await page.reload();
  await gotoPromptsPage(page);
  await page.getByRole("button", { name: "管理", exact: true }).click();
  const manager = page.getByRole("dialog", { name: "提示词标签管理", exact: true });
  await expect(manager).toBeVisible();
  const remove = manager.getByRole("button", {
    name: "移除快捷标签：e2e-confirm-quick",
    exact: true,
  });
  await expect(remove).toBeVisible();

  await remove.click();
  const confirm = page.getByRole("dialog", { name: "移除快捷标签", exact: true });
  await expect(confirm).toBeVisible();
  await expect(
    confirm.getByText("普通标签与已添加的标签不受影响。", { exact: false }),
  ).toBeVisible();
  await confirm.getByRole("button", { name: "取消", exact: true }).click();
  await expect(remove).toBeVisible();

  await remove.click();
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(remove).toBeVisible();

  await remove.click();
  await confirm.getByRole("button", { name: "移除", exact: true }).click();
  await expectToastAndDismiss(page, "已移除快捷标签「e2e-confirm-quick」");
  await expect(remove).toHaveCount(0);
  e2eLog.info("[step] 确认后才移除快捷标签");
});

test("提示词详情：快捷标签从管理弹窗拖入，详情页只能点击添加", async ({ page }) => {
  await clearQuickTags(page);
  await gotoPromptsPage(page);
  const content = `e2e 快捷标签提示词 ${Date.now()}`;
  const tag = `e2e-quick-prompt-${Date.now()}`;
  await createPromptViaDialog(page, content);
  const id = await findPromptIdByContent(page, content);

  await page.getByRole("button", { name: "管理", exact: true }).click();
  const manager = page.getByRole("dialog", { name: "提示词标签管理", exact: true });
  await expect(manager).toBeVisible();
  await createTagViaManager(page, manager, tag);
  await manager.getByPlaceholder("搜索标签…", { exact: true }).fill(tag);
  await dragToQuick(page, manager, tag);
  await expectToastAndDismiss(page, `已添加快捷标签「${tag}」`);
  await expect(
    manager.getByRole("button", { name: `移除快捷标签：${tag}`, exact: true }),
  ).toBeVisible();
  await manager.getByTitle("关闭", { exact: true }).click();

  const detail = await openPromptDetail(page, content);
  const quick = detail.getByRole("button", { name: `添加快捷标签：${tag}`, exact: true });
  await expect(quick).toBeVisible();
  await expect(
    detail.getByRole("button", { name: `移除快捷标签：${tag}`, exact: true }),
  ).toHaveCount(0);
  await quick.click();
  await expectToastAndDismiss(page, `已添加标签「${tag}」`);
  await expect(quick).toHaveAttribute("aria-disabled", "true");
  expect(await getItemTagNames(page, "prompt", id)).toContain(tag);
  e2eLog.info("[step] 提示词快捷标签可添加、不可在详情修改");
  await closeDetail(detail);
});

test("图像详情：快捷标签从管理弹窗拖入，详情页只能点击添加", async ({ page, app }) => {
  await clearQuickTags(page);
  await gotoImagesPage(page);
  const { promptContent, imageId } = await uploadImageWithPrompt(
    page,
    `e2e 快捷标签图像 ${Date.now()}`,
    app.mockImagePath,
  );
  const tag = `e2e-quick-image-${Date.now()}`;

  await page.getByRole("button", { name: "管理", exact: true }).click();
  const manager = page.getByRole("dialog", { name: "图像标签管理", exact: true });
  await expect(manager).toBeVisible();
  await createTagViaManager(page, manager, tag);
  await manager.getByPlaceholder("搜索标签…", { exact: true }).fill(tag);
  await dragToQuick(page, manager, tag);
  await expectToastAndDismiss(page, `已添加快捷标签「${tag}」`);
  await expect(
    manager.getByRole("button", { name: `移除快捷标签：${tag}`, exact: true }),
  ).toBeVisible();
  await manager.getByTitle("关闭", { exact: true }).click();

  const detail = await openImageDetail(page, promptContent);
  const quick = detail.getByRole("button", { name: `添加快捷标签：${tag}`, exact: true });
  await expect(quick).toBeVisible();
  await expect(
    detail.getByRole("button", { name: `移除快捷标签：${tag}`, exact: true }),
  ).toHaveCount(0);
  await quick.click();
  await expectToastAndDismiss(page, `已添加标签「${tag}」`);
  await expect(quick).toHaveAttribute("aria-disabled", "true");
  expect(await getItemTagNames(page, "image", imageId)).toContain(tag);
  e2eLog.info("[step] 图像快捷标签可添加、不可在详情修改");
  await closeDetail(detail);
});
