/**
 * 缩略图懒自愈只在图像主页常驻：磁盘缩略图被删后，进入图像主页应重建并真实加载。
 * 进程重启 / 运行中滚动的开销超过单条 10s 预算，这里用命令缝造图 + 首次进入主页触发校验。
 */
import fs from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import {
  cardById,
  cardImage,
  deleteImageThumbnail,
  getImagePaths,
  gotoImagesPage,
  invokeCommand,
  test,
  writePng,
} from "./e2e-helpers";

test("图像主页：缩略图被删后进入主页应自动重建并加载", async ({ page, app }) => {
  const stamp = Date.now();
  writePng(app.mockImagePath);
  const created = await invokeCommand<{
    results: Array<{ image: { id: string; file_name: string } }>;
  }>(page, "create_prompt_with_images", {
    content: `e2e 图像主页自愈 ${stamp}`,
    title: null,
    imagePaths: [app.mockImagePath],
  });
  expect(created.results).toHaveLength(1);
  const { id: imageId } = created.results[0].image;

  const paths = await getImagePaths(page, imageId);
  expect(paths?.thumbnail_path, "导入后应有缩略图路径").toBeTruthy();
  const thumbFull = path.join(app.dataDir, paths!.thumbnail_path);
  expect(fs.existsSync(thumbFull), "缩略图文件应存在").toBe(true);
  await deleteImageThumbnail(page, imageId);

  await gotoImagesPage(page);
  await expect.poll(() => fs.existsSync(thumbFull), { timeout: 4_000 }).toBe(true);

  const card = cardById(page, imageId);
  await expect(card).toBeVisible();
  await expect
    .poll(async () => cardImage(card).evaluate((el) => (el as HTMLImageElement).naturalWidth), {
      timeout: 3_000,
    })
    .toBeGreaterThan(0);
  expect((await getImagePaths(page, imageId))?.thumbnail_path).toBe(paths!.thumbnail_path);
});
