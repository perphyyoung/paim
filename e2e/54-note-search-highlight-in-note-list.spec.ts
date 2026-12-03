/**
 * 笔记主页搜索高亮：后端已按 title / plain_text 过滤，列表把命中词显示为 <mark>。
 * 标题命中高亮标题；正文命中在第二行显示命中片段；清空搜索后恢复原列表。
 */
import { expect } from "@playwright/test";
import { createNoteViaUI, gotoNotesPage, test } from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("笔记搜索高亮标题与正文命中词，清空后恢复", async ({ page }) => {
  await gotoNotesPage(page);
  const stamp = Date.now();
  const title = `e2e 搜索高亮标题 ${stamp}`;
  const content = `开头文本，命中正文词在中间，结尾文本。`;
  await createNoteViaUI(page, title, content);

  const noteList = page.getByRole("complementary", { name: "笔记列表", exact: true });
  const row = noteList.getByRole("listitem").filter({ hasText: title });
  const search = page.getByLabel("搜索笔记", { exact: true });

  await search.fill("命中正文词");
  await expect(row.locator("mark")).toHaveText(["命中正文词"]);
  e2eLog.info("[step] 正文命中词在第二行片段中高亮");

  await search.fill(title);
  await expect(row.locator("mark").first()).toHaveText(title);
  e2eLog.info("[step] 标题命中词在标题中高亮");

  await search.fill(`/命中正文词/`);
  await expect(row.locator("mark")).toHaveText(["命中正文词"]);
  e2eLog.info("[step] /.../ 正则命中词同样高亮");

  await search.fill("");
  await expect(row.locator("mark")).toHaveCount(0);
  await expect(row.getByText(title, { exact: true })).toBeVisible();
  e2eLog.info("[step] 清空搜索后高亮消失");
});
