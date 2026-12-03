/**
 * 笔记搜索面板：覆盖式命中卡片、限制结果数、点击后只打开笔记并定位 / 高亮目标位置。
 * 主列表保持普通列表，不再内联显示命中词。
 */
import { expect } from "@playwright/test";
import { createNoteViaUI, gotoNotesPage, openNoteSearch, test } from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("笔记搜索面板展示命中卡片，点击后定位标题与正文", async ({ page }) => {
  await gotoNotesPage(page);
  const stamp = Date.now();
  const title = `e2e 搜索面板标题 ${stamp}`;
  const bodyMarker = `命中正文词${stamp}`;
  const filler = Array.from({ length: 30 }, (_, i) => `占位段落 ${i + 1}`).join("\n\n");
  await createNoteViaUI(page, title, `${filler}\n\n${bodyMarker}\n\n结尾文本`);

  let panel = await openNoteSearch(page);
  let input = panel.getByLabel("搜索笔记", { exact: true });
  await input.fill(bodyMarker);
  const cards = panel.getByRole("option");
  await expect(cards).toHaveCount(1);
  await expect(cards.first().locator("mark")).toHaveText(bodyMarker);
  const snippetLines = cards.first().locator("[data-snippet-line]");
  await expect(snippetLines).toHaveCount(3);
  await expect(snippetLines.nth(1).locator("mark")).toHaveText(bodyMarker);
  await expect(panel.getByRole("status")).toContainText("命中 1 条笔记");
  await expect
    .poll(async () => {
      const columns = await panel
        .getByRole("listbox", { name: "笔记搜索命中", exact: true })
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(/\s+/).length);
      return columns;
    })
    .toBe(2);
  e2eLog.info("[step] 搜索面板显示正文命中卡片，结果区为两列网格");

  const preview = page.getByRole("region", { name: "Markdown 预览" });
  await cards.first().click();
  await expect(panel).toBeHidden();
  await expect.poll(() => preview.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(page.getByRole("status").filter({ hasText: "已定位正文命中" })).toHaveCount(1);
  e2eLog.info("[step] 点击正文卡片后滚动并高亮目标位置");

  panel = await openNoteSearch(page);
  input = panel.getByLabel("搜索笔记", { exact: true });
  await input.fill(title);
  await expect(cards).toHaveCount(1);
  await expect(cards.first().locator("mark")).toHaveText(title);
  await cards.first().click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "已定位标题第 1 处命中" })).toHaveCount(
    1,
  );
  const titleInput = page.getByLabel("笔记标题", { exact: true });
  expect(await titleInput.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(0);
  expect(await titleInput.evaluate((el: HTMLInputElement) => el.selectionEnd)).toBe(title.length);
  e2eLog.info("[step] 点击标题卡片后选中标题命中词");
});
