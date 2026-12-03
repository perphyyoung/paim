/**
 * 公共实体选择器外壳：笔记引用选择器的两个页签都带统一筛选栏，
 * 提示词页签提供独立的排序选项，后续可按同一数据源继续扩展筛选。
 */
import path from "node:path";
import { expect } from "@playwright/test";
import {
  addItemTag,
  createNoteViaUI,
  gotoNotesPage,
  invokeCommand,
  seedPrompts,
  test,
  writePng,
} from "./e2e-helpers";

test("实体选择器：笔记引用标签过滤与页签筛选隔离", async ({ page, app }) => {
  const stamp = Date.now();
  const tag = `e2e-picker-tag-${stamp}`;
  type ImportResult = { results: { image: { id: string; file_name: string } }[] };
  const taggedPath = path.join(app.dataDir, `e2e-tagged-${stamp}.png`);
  const untaggedPath = path.join(app.dataDir, `e2e-untagged-${stamp}.png`);
  writePng(taggedPath);
  writePng(untaggedPath);
  const created = await invokeCommand<ImportResult>(page, "create_prompt_with_images", {
    content: `e2e 选择器造数 ${stamp}`,
    title: null,
    imagePaths: [taggedPath, untaggedPath],
  });
  expect(created.results).toHaveLength(2);
  const [taggedImage, untaggedImage] = created.results.map((r) => r.image);
  await addItemTag(page, "image", taggedImage.id, tag);

  await gotoNotesPage(page);
  await createNoteViaUI(page, `e2e 公共选择器 ${stamp}`, "正文");

  await page.getByRole("button", { name: "添加引用", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "选择引用", exact: true });
  const filter = picker.getByRole("group", { name: "筛选", exact: true });

  await expect(filter.getByPlaceholder("搜索文件名/备注/标签", { exact: true })).toBeVisible();
  await filter.getByRole("button", { name: /所有标签/ }).click();
  // SearchableSelect 面板 Teleport 到 body，搜索框不在筛选 fieldset 内。
  await page.getByPlaceholder("搜索…", { exact: true }).fill(tag);
  await page.getByRole("button", { name: tag, exact: true }).click();
  await expect(
    picker.getByRole("button", {
      name: `选择图像 ${taggedImage.file_name}`,
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    picker.getByRole("button", {
      name: `选择图像 ${untaggedImage.file_name}`,
      exact: true,
    }),
  ).toHaveCount(0);

  const sort = filter.getByRole("combobox", { name: "排序依据", exact: true });
  await sort.selectOption("fileName");
  await expect(sort).toHaveValue("fileName");

  await picker.getByRole("button", { name: "提示词", exact: true }).click();
  await expect(filter.getByPlaceholder("搜索标题/内容/翻译/备注", { exact: true })).toBeVisible();
  await expect(filter.getByRole("button", { name: /所有标签/ })).toBeVisible();
  await expect(sort).toHaveValue("updatedAt");
  const promptSort = filter.getByRole("combobox", { name: "排序依据", exact: true });
  expect(await promptSort.locator("option").allTextContents()).toEqual([
    "更新时间",
    "创建时间",
    "标题",
  ]);
  await promptSort.selectOption("title");
  await expect(promptSort).toHaveValue("title");
});

test("实体选择器：提示词页签最多展示 100 条", async ({ page }) => {
  const stamp = Date.now();
  await seedPrompts(
    page,
    Array.from({ length: 101 }, (_, i) => `e2e 引用上限 ${stamp}-${i}`),
  );
  await gotoNotesPage(page);
  await createNoteViaUI(page, `e2e 引用上限笔记 ${stamp}`, "正文");

  await page.getByRole("button", { name: "添加引用", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "选择引用", exact: true });
  await picker.getByRole("button", { name: "提示词", exact: true }).click();

  await expect(picker.getByRole("listitem")).toHaveCount(100);
  await expect(picker.getByRole("button", { name: "加载更多", exact: true })).toHaveCount(0);
});
