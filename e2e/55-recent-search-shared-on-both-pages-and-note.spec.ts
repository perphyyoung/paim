/**
 * 三个搜索入口共用最近 10 个搜索词：主页搜索、笔记搜索面板共享同一份 localStorage 数据；
 * 支持单条删除、全部清空；点击输入框或时钟按钮打开浮层，笔记面板进入即展开。
 */
import { expect } from "@playwright/test";
import {
  createNoteViaUI,
  gotoImagesPage,
  gotoNotesPage,
  gotoPromptsPage,
  openNoteSearch,
  test,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("最近搜索词三入口共享，支持单删与清空", async ({ page }) => {
  const stamp = Date.now();
  const first = `共享词A${stamp}`;
  const second = `共享词B${stamp}`;

  await gotoPromptsPage(page);
  await page.getByLabel("搜索", { exact: true }).fill(first);
  await page.getByRole("button", { name: "最近搜索", exact: true }).click();
  await expect(page.getByRole("group", { name: "最近搜索", exact: true })).toBeVisible();
  await expect(
    page
      .getByRole("group", { name: "最近搜索", exact: true })
      .getByRole("button", { name: first, exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  e2eLog.info("[step] 提示词搜索产生最近词");

  await gotoImagesPage(page);
  await page.getByRole("button", { name: "最近搜索", exact: true }).click();
  await expect(
    page
      .getByRole("group", { name: "最近搜索", exact: true })
      .getByRole("button", { name: first, exact: true }),
  ).toBeVisible();
  e2eLog.info("[step] 图像主页复用同一最近词");

  await gotoNotesPage(page);
  const searchPanel = await openNoteSearch(page);
  await expect(searchPanel.getByRole("group", { name: "最近搜索", exact: true })).toBeVisible();
  e2eLog.info("[step] 笔记搜索面板进入即显示历史");
  await searchPanel.getByLabel("搜索笔记", { exact: true }).fill(second);
  await searchPanel.getByRole("button", { name: "最近搜索", exact: true }).click();
  await expect(searchPanel.getByRole("group", { name: "最近搜索", exact: true })).toBeVisible();
  await expect(
    searchPanel
      .getByRole("group", { name: "最近搜索", exact: true })
      .getByRole("button", { name: second, exact: true }),
  ).toBeVisible();
  await expect(
    searchPanel
      .getByRole("group", { name: "最近搜索", exact: true })
      .getByRole("button", { name: first, exact: true }),
  ).toBeVisible();

  await searchPanel.getByRole("button", { name: `删除最近搜索：${first}`, exact: true }).click();
  await expect(
    searchPanel
      .getByRole("group", { name: "最近搜索", exact: true })
      .getByRole("button", { name: first, exact: true }),
  ).toHaveCount(0);
  e2eLog.info("[step] 单条删除生效");

  await searchPanel.getByRole("button", { name: "清空全部", exact: true }).click();
  await expect(searchPanel.getByText("暂无最近搜索", { exact: true })).toBeVisible();
  e2eLog.info("[step] 全部清空生效");

  await page.keyboard.press("Escape");
  await expect(searchPanel).toBeHidden();
  await gotoImagesPage(page);
  await page.getByRole("button", { name: "最近搜索", exact: true }).click();
  await expect(page.getByText("暂无最近搜索", { exact: true })).toBeVisible();
});

test("笔记搜索历史滚动不带动背后的笔记预览", async ({ page }) => {
  // 在应用模块初始化前注入，避免 pagehide 的 flush 覆盖种子数据。
  await page.addInitScript(() => {
    localStorage.setItem(
      "paim.search.recent.v1",
      JSON.stringify(Array.from({ length: 10 }, (_, i) => ({ q: `历史词${i + 1}`, regex: false }))),
    );
  });
  await page.reload();
  await gotoNotesPage(page);

  const filler = Array.from({ length: 40 }, (_, i) => `滚动占位 ${i + 1}`).join("\n\n");
  await createNoteViaUI(page, `滚动测试 ${Date.now()}`, filler);
  const preview = page.getByRole("region", { name: "Markdown 预览" });
  const before = await preview.evaluate((el) => el.scrollTop);

  const panel = await openNoteSearch(page);
  const recentList = panel.locator("[data-recent-list]");
  await expect(recentList).toBeVisible();
  await recentList.hover();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => recentList.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await preview.evaluate((el) => el.scrollTop)).toBe(before);
});

test("输入法组合中间态不写入搜索历史", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("paim.search.recent.v1", JSON.stringify([{ q: "已有词", regex: false }]));
  });
  await page.reload();
  await gotoNotesPage(page);

  const panel = await openNoteSearch(page);
  const input = panel.getByLabel("搜索笔记", { exact: true });
  await input.evaluate((el) => {
    const target = el as HTMLInputElement;
    target.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    for (const value of ["hsj", "hsjw"]) {
      target.value = value;
      target.dispatchEvent(
        new InputEvent("input", { bubbles: true, data: value, isComposing: true }),
      );
    }
    target.value = "红酒";
    target.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "红酒" }));
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });

  await expect(input).toHaveValue("红酒");
  await expect(panel).toBeVisible();
  const group = panel.getByRole("group", { name: "最近搜索", exact: true });
  if ((await group.count()) === 0) {
    await panel.getByRole("button", { name: "最近搜索", exact: true }).click();
  }
  await expect(group.getByRole("button", { name: "红酒", exact: true })).toBeVisible();
  await expect(group.getByRole("button", { name: "hsj", exact: true })).toHaveCount(0);
  await expect(group.getByRole("button", { name: "hsjw", exact: true })).toHaveCount(0);
  e2eLog.info("[step] IME 中间态与确认 Enter 未写入搜索历史");
});
