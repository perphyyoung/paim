/**
 * 笔记主页核心链路：新建 → 插入图像 / 提示词引用 → 保存 → 阅读态跳转对侧详情。
 * 引用以 Markdown 占位符存储，保存时由后端重建关系表；本用例同时直查库确认关系。
 */
import path from "node:path";
import { expect } from "@playwright/test";
import {
  closeDetail,
  closeFullscreenViewer,
  createNoteViaUI,
  findPromptIdByContent,
  gotoNotesPage,
  invokeCommand,
  navIndexInput,
  openFullscreenViewer,
  openNoteRow,
  seedSimilarityVectors,
  test,
  uploadImagesWithPrompt,
  writePng,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

interface NoteDetailForAssert {
  note: { content_md: string };
  images: { source_id: string }[];
  prompts: { source_id: string }[];
}

test("新建笔记并引用图像与提示词", async ({ page, app }) => {
  const promptContent = `e2e 笔记引用提示词 ${Date.now()}`;
  const imagePaths = app.mockImagePaths.slice(0, 2);
  const fileNames = imagePaths.map((p) => path.basename(p));
  const { imageIds, promptContent: createdPrompt } = await uploadImagesWithPrompt(
    page,
    promptContent,
    imagePaths,
  );
  expect(imageIds, "应上传两张图像").toHaveLength(2);
  const promptId = await findPromptIdByContent(page, createdPrompt);
  const extraPrompt = await invokeCommand<{ id: string }>(page, "create_prompt", {
    content: `e2e 无首图提示词 ${Date.now()}`,
    title: null,
  });
  e2eLog.info(`[step] 已准备两张图像 ${imageIds.join(" / ")} / 提示词 ${promptId}`);

  await gotoNotesPage(page);
  const title = `e2e 笔记 ${Date.now()}`;
  await createNoteViaUI(page, title, "第一段正文");
  await expect(page.getByText(title, { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "添加引用", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "选择引用" });
  await expect(picker).toBeVisible();

  for (const fileName of fileNames) {
    await picker.getByRole("button", { name: `选择图像 ${fileName}`, exact: true }).click();
  }
  await picker.getByRole("button", { name: "提示词", exact: true }).click();
  const pickerPromptCard = picker.getByRole("button", {
    name: `选择提示词 ${promptId}`,
    exact: true,
  });
  const extraPromptCard = picker.getByRole("button", {
    name: `选择提示词 ${extraPrompt.id}`,
    exact: true,
  });
  await expect(pickerPromptCard).toBeVisible();
  await expect(extraPromptCard).toBeVisible();
  await expect(
    pickerPromptCard.getByRole("img", { name: `${promptId} 的首图`, exact: true }),
  ).toBeVisible();
  // 顺序本身是要断言的语义：两张提示词卡片应在同一行，分别占两列。
  const promptBox = (await pickerPromptCard.boundingBox())!;
  const extraPromptBox = (await extraPromptCard.boundingBox())!;
  expect(Math.abs(promptBox.y - extraPromptBox.y)).toBeLessThan(4);
  expect(Math.abs(promptBox.x - extraPromptBox.x)).toBeGreaterThan(promptBox.width / 2);

  await pickerPromptCard.click();
  await picker.getByRole("button", { name: "插入引用", exact: true }).click();
  await expect(picker).toBeHidden();

  const source = page.getByLabel("笔记内容", { exact: true });
  const sourceAfterInsert = await source.inputValue();
  expect(sourceAfterInsert.startsWith("第一段正文\n\n[[paim:image:")).toBe(true);
  expect(sourceAfterInsert).not.toContain("\n\n\n");
  expect(sourceAfterInsert.endsWith("\n\n")).toBe(false);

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
  e2eLog.info("[step] 笔记已自动保存（含两类引用）");

  const detailPane = page.getByRole("region", { name: "笔记详情", exact: true });
  const noteList = page.getByRole("complementary", { name: "笔记列表", exact: true });
  const noteRow = noteList.getByRole("listitem").filter({ hasText: title });
  await expect(
    noteRow.getByRole("checkbox", { name: `选择笔记 ${title}`, exact: true }),
  ).toHaveCount(1);
  await expect(noteRow.getByAltText("", { exact: true })).toBeVisible();
  await expect(noteRow.getByText(title, { exact: true })).toBeVisible();
  await expect(noteRow.getByText("第一段正文", { exact: true })).toHaveCount(0);
  await expect(noteRow.getByText(/图像 \d+ · 提示词 \d+/)).toHaveCount(0);
  await expect(
    noteRow.getByText(/\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4}/),
  ).toHaveCount(0);
  await detailPane.getByRole("button", { name: "收藏", exact: true }).click();
  await expect(noteRow.getByRole("img", { name: "已收藏", exact: true })).toBeVisible();

  const detailMeta = detailPane.getByRole("group", { name: "笔记信息", exact: true });
  await expect(detailMeta).toContainText("图像 2 · 提示词 1");
  await expect(detailMeta).toHaveText(/图像 2 · 提示词 1 · .*\d/);
  e2eLog.info("[step] 列表项只留复选框/首图/标题/星标，统计与时间移到笔记详情状态栏");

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
      const ids = await invokeCommand<string[]>(page, "list_note_ids", {
        query: {
          offset: 0,
          limit: 10,
          search: title,
          search_mode: "Substring",
          sort: "updatedAt",
          desc: true,
        },
      });
      const note = await invokeCommand<NoteDetailForAssert>(page, "get_note", { id: ids[0] });
      return (note.note.content_md.match(/\[\[paim:image:[A-Za-z0-9_]+\?h=240\]\]/g) ?? []).length;
    })
    .toBe(2);

  const noteIds = await invokeCommand<string[]>(page, "list_note_ids", {
    query: {
      offset: 0,
      limit: 10,
      search: title,
      search_mode: "Substring",
      sort: "updatedAt",
      desc: true,
    },
  });
  expect(noteIds.length, "库内应只有一条目标笔记").toBe(1);
  const detail = await invokeCommand<NoteDetailForAssert>(page, "get_note", { id: noteIds[0] });
  for (const imageId of imageIds) {
    expect(detail.note.content_md).toContain(imageId);
    expect(detail.images.map((item) => item.source_id)).toContain(imageId);
  }
  expect(
    (detail.note.content_md.match(/\[\[paim:image:[A-Za-z0-9_]+\?h=240\]\]/g) ?? []).length,
  ).toBe(2);
  expect(detail.note.content_md).toContain(`[[paim:prompt:${promptId}]]`);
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

test("重复引用显示第几次/共几次角标", async ({ page, app }) => {
  const stamp = Date.now();
  const imagePath = path.join(app.dataDir, `e2e-dup-ref-${stamp}.png`);
  writePng(imagePath);
  const created = await invokeCommand<{
    prompt: { id: string };
    results: Array<{ image: { id: string; file_name: string } }>;
  }>(page, "create_prompt_with_images", {
    content: `e2e 重复角标提示词 ${stamp}`,
    title: null,
    imagePaths: [imagePath],
  });
  const imageId = created.results[0].image.id;
  const promptId = created.prompt.id;

  const title = `e2e 重复角标笔记 ${stamp}`;
  const content = [
    "开头",
    "",
    `[[paim:image:${imageId}]] [[paim:image:${imageId}]]`,
    "",
    `[[paim:prompt:${promptId}]]`,
    "",
    `[[paim:prompt:${promptId}]]`,
    "",
    `[[paim:image:${imageId}]]`,
  ].join("\n");
  await invokeCommand(page, "create_note", { title, contentMd: content });
  // 播种向量让详情的相似度入口可用；详情卡片走 imageCardsByIds 现取，播种后新开即带 has_vec。
  await seedSimilarityVectors(page, [
    { kind: "Image", id: imageId, values: [1, 0] },
    { kind: "Prompt", id: promptId, values: [1, 0] },
  ]);
  // 命令缝写库绕过 UI，需刷新列表缓存；同文件上一用例已停留在笔记页，单纯导航不会重载。
  await page.getByTitle(/刷新缓存/).click();

  await gotoNotesPage(page);
  await openNoteRow(page, title);
  await page.getByRole("button", { name: "分栏", exact: true }).click();

  const preview = page.getByRole("region", { name: "Markdown 预览" });
  await expect(preview.getByText("重复 1/3", { exact: true })).toBeVisible();
  await expect(preview.getByText("重复 2/3", { exact: true })).toBeVisible();
  await expect(preview.getByText("重复 3/3", { exact: true })).toBeVisible();
  await expect(preview.getByText("重复 1/1", { exact: true })).toHaveCount(0);
  await expect(preview.getByText("重复 1/3", { exact: true }).getAttribute("title")).resolves.toBe(
    "本笔记第 1 次引用，共 3 次",
  );
  e2eLog.info("[step] 重复引用按 kind+id 标出第几次/共几次，单次引用不渲染角标");

  // 右上打开按钮进入详情：快照保留重复引用（3 张同图 / 2 条同提示词），按查看顺序翻页。
  // 角标 span 的父节点就是图像卡（提示词卡角标在 header 内，再上一层才是 article）。
  const firstImageCard = preview.getByText("重复 1/3", { exact: true }).locator("xpath=..");
  await firstImageCard.hover();
  await firstImageCard.getByRole("button", { name: /在图像详情页打开/ }).click();
  const imageDetail = page.getByRole("dialog", { name: "图像详情" });
  await expect(imageDetail).toBeVisible();
  const imageIndex = imageDetail.getByRole("textbox", {
    name: "跳转到指定序号",
    exact: true,
  });
  await expect(imageIndex).toHaveValue("1");
  await imageDetail.getByTitle("下一个", { exact: true }).click();
  await expect(imageIndex).toHaveValue("2");
  // 第二次用方向键：笔记直接打开的嵌套槽是自己这层的栈顶，方向上键应可用（旧逻辑 anyOpen 会误停）。
  await page.keyboard.press("ArrowRight");
  await expect(imageIndex).toHaveValue("3");
  e2eLog.info("[step] 详情快照保留重复：同图三次进入后按按钮/方向键翻到 2/3、3/3");

  // 笔记详情里的相似度入口：结果页是页面级单例，笔记页也需挂载，否则点了没反应。
  await imageDetail
    .getByRole("button", {
      name: `以图像 ${created.results[0].image.file_name} 搜索相似项`,
      exact: true,
    })
    .click();
  const similarModal = page.getByRole("dialog", { name: "相似结果", exact: true });
  await expect(similarModal).toBeVisible();
  await closeDetail(similarModal);
  await expect(imageDetail).toBeVisible();
  e2eLog.info("[step] 笔记详情点相似度入口打开结果页，关闭后详情保留");
  await closeDetail(imageDetail);

  const firstPromptCard = preview.getByText("重复 1/2", { exact: true }).locator("xpath=../..");
  await firstPromptCard.hover();
  await firstPromptCard.getByRole("button", { name: /在提示词详情页打开/ }).click();
  const promptDetail = page.getByRole("dialog", { name: "提示词详情" });
  await expect(promptDetail).toBeVisible();
  const promptIndex = promptDetail.getByRole("textbox", {
    name: "跳转到指定序号",
    exact: true,
  });
  await expect(promptIndex).toHaveValue("1");
  await page.keyboard.press("ArrowRight");
  await expect(promptIndex).toHaveValue("2");
  e2eLog.info("[step] 提示词侧对称：重复两次用方向键翻到 2/2");

  await promptDetail.getByRole("button", { name: "以提示词内容搜索相似项", exact: true }).click();
  await expect(similarModal).toBeVisible();
  await closeDetail(similarModal);
  await expect(promptDetail).toBeVisible();
  e2eLog.info("[step] 提示词详情同样能打开结果页（sourceKind 取 state 动态值）");
  await closeDetail(promptDetail);

  // 双击预览里的第 2 张图：以正文全部图像为快照（3 张，含重复），开场停在第 2 位。
  const viewer = await openFullscreenViewer(app, preview, 1);
  await expect(navIndexInput(viewer)).toHaveValue("2");
  await viewer.getByTitle("下一个", { exact: true }).click();
  await expect(navIndexInput(viewer)).toHaveValue("3");
  await closeFullscreenViewer(app, viewer);
  e2eLog.info("[step] 笔记图像双击进全屏，快照为正文图像顺序（含重复），按位置翻页");

  // 源码高亮层按物理行分行，data-line 从 1 递增（软换行不增号，空行也占一行）。
  const sourceLines = page.locator("[data-note-source-highlight] .note-source-line");
  const physicalLines = (await page.getByLabel("笔记内容", { exact: true }).inputValue()).split(
    "\n",
  );
  await expect(sourceLines).toHaveCount(physicalLines.length);
  expect(
    await sourceLines.evaluateAll((els) => els.map((el) => el.getAttribute("data-line"))),
  ).toEqual(physicalLines.map((_, i) => String(i + 1)));
  e2eLog.info("[step] 源码区显示物理行号，按 \\n 计数、空行占号");
});
