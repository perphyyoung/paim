/**
 * 相似度索引任务层：进度弹窗由 App 全局持有，设置页关闭不影响显示；
 * 假 embedding 无延迟，暂停 / 最小化的时序不稳定，这里只钉住确定性的完成结果弹窗。
 */
import { expect } from "@playwright/test";
import {
  closeSimilaritySettings,
  gotoPromptsPage,
  openSimilaritySettings,
  seedPrompts,
  test,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("相似度索引：进度弹窗全局显示，完成后可见结果并关闭", async ({ page }) => {
  await gotoPromptsPage(page);
  await seedPrompts(page, [`e2e 索引任务层 ${Date.now()}`]);

  const settings = await openSimilaritySettings(page);
  await settings.getByRole("button", { name: "提示词向量索引：增量索引", exact: true }).click();
  await page.getByRole("button", { name: "开始", exact: true }).click();

  const modal = page.getByRole("dialog", { name: "提示词向量索引进度", exact: true });
  await expect(modal).toBeVisible();
  await expect(modal.getByText("索引完成：成功 1 条，失败 0 条")).toBeVisible();
  e2eLog.info("[step] 索引任务完成后结果由全局弹窗显示");

  // 任务层是 App 级组件：结果弹窗关闭后设置面板仍在；两者都可各自关闭
  await modal.getByRole("button", { name: "关闭索引任务", exact: true }).click();
  await expect(modal).toBeHidden();
  await closeSimilaritySettings(page);
});
