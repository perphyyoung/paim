/**
 * 打标签后「特殊标签计数」的刷新（提示词 / 图像主页）。
 *
 * 背景：特殊标签（「无标」等）的命中数是后端聚合、主页拉取后**存在内存**里的，不会随卡片列表
 * 自动更新；而打标签会让「无标」计数减少。此前批量添加标签 / 拖拽添加标签两条入口只刷新了
 * 筛选区（普通标签计数与标签源），特殊标签计数没刷 → 给「无标」条目打完标签，无标的计数仍是旧值
 * （根因与修法见 docs/lessons.md 第 23 节）。
 *
 * 断言用「无标」chip 的出现/消失：chip 只在计数 > 0 时渲染（TagFilterPanel），于是
 * 「最后一条无标条目被打上标签」等价于 chip 消失——比读数字稳（计数是内存值，直接查库证明不了主页刷新）。
 *
 * 五条用例按「改了会影响特殊计数的数据」的入口分：① 提示词主页批量添加标签 ② 图像主页拖拽添加标签
 * （断言「无标」chip 消失）③④ 两个主页卡片上的**单张收藏**（断言「收藏」chip 出现 / 消失）
 * ⑤ 相似度设置增量索引（断言「无向」chip 消失）。
 * 用例 2 的拖拽源标签先用批量入口创建（顺带让筛选区出现该标签）；若批量刷新坏了，用例 1 会先红。
 * 另有首条前置冒烟（不属计数主题）：钉住通用设置面板已还原为单页独占布局仍可打开。
 */
import { expect } from "@playwright/test";
import {
  cardById,
  closeSettings,
  dragTagToCard,
  closeSimilaritySettings,
  createPromptViaDialog,
  enterBatchMode,
  expectToastAndDismiss,
  findPromptIdByContent,
  gotoImagesPage,
  gotoPromptsPage,
  openBatchAddTagDialog,
  openSettings,
  runSimilarityIndex,
  specialTagChip,
  test,
  uploadImageWithPrompt,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

const NO_TAG = "无标";
const NO_VEC = "无向";
const TAG = "e2e-计数标签";

// 通用设置面板已还原成单页独占布局：本文件后续用例都只开「相似度设置」面板，
// 故在此钉住通用面板仍可打开、且已无页签。
test("通用设置面板：独占布局仍可打开并含外观与数据两组", async ({ page }) => {
  const panel = await openSettings(page);
  await expect(panel.getByText("外观")).toBeVisible();
  await expect(panel.getByText("数据目录", { exact: true })).toBeVisible();
  await expect(panel.getByRole("tab")).toHaveCount(0);
  await closeSettings(page);
});

test("提示词主页批量添加标签后：无标计数随之刷新（chip 消失）", async ({ page }) => {
  // 文件首个用例：实例刚起、库里只有这一条提示词 → 无标计数恒为 1
  const content = `e2e 无标批量 ${Date.now()}`;
  await createPromptViaDialog(page, content);
  await expect(specialTagChip(page, NO_TAG)).toBeVisible();
  e2eLog.info("[step] 新建提示词无标签，无标 chip 可见");

  await enterBatchMode(page, content);
  const toolbar = page.getByRole("toolbar", { name: "批量操作", exact: true });
  await expect(toolbar).toBeVisible();
  await expect(toolbar.getByRole("group", { name: "选择操作", exact: true })).toBeVisible();
  await expect(toolbar.getByRole("group", { name: "常规操作", exact: true })).toBeVisible();
  await expect(toolbar.getByRole("group", { name: "危险操作", exact: true })).toBeVisible();
  await expect(toolbar.getByRole("separator")).toHaveCount(3);
  await expect(toolbar.getByRole("button", { name: "切换收藏", exact: true })).not.toHaveAttribute(
    "aria-pressed",
    /.+/,
  );
  await expect(toolbar.getByRole("button", { name: "添加标签", exact: true })).toHaveClass(
    /action-primary/,
  );
  await expect(toolbar.getByRole("button", { name: "切换收藏", exact: true })).toHaveClass(
    /action-favorite/,
  );
  await expect(toolbar.getByRole("button", { name: "删除到回收站", exact: true })).toHaveClass(
    /action-danger/,
  );

  await toolbar.getByRole("button", { name: "添加标签", exact: true }).click();
  const input = page.getByPlaceholder("标签名", { exact: true });
  await expect(input).toBeVisible();
  await input.fill(TAG);
  await input.press("Enter");
  await expectToastAndDismiss(page, "已为 1 个提示词添加标签");

  // 唯一的无标条目已被打上标签 → 计数应归零、chip 消失（修复前计数不刷新，chip 仍在）
  await expect(specialTagChip(page, NO_TAG)).toBeHidden();
  e2eLog.info("[step] 无标 chip 已消失（计数已刷新）");
});

test("图像主页拖拽添加标签后：无标计数随之刷新（chip 消失）", async ({ page, app }) => {
  // 两张无标签图像：第一张用批量入口挂标签（同时让筛选区出现该标签，作为拖拽源）
  const first = await uploadImageWithPrompt(
    page,
    `e2e 无标拖拽 A ${Date.now()}`,
    app.mockImagePath,
  );
  const second = await uploadImageWithPrompt(
    page,
    `e2e 无标拖拽 B ${Date.now()}`,
    app.mockImagePath,
  );
  await expect(specialTagChip(page, NO_TAG)).toBeVisible();

  const input = await openBatchAddTagDialog(page, first.promptContent);
  await input.fill(TAG);
  await input.press("Enter");
  await expectToastAndDismiss(page, "已为 1 张图像添加标签");

  // 拖第二张：它是最后一条无标图像 → 打上标签后无标计数应归零
  await dragTagToCard(page, TAG, second.promptContent);
  await expectToastAndDismiss(page, `已添加标签「${TAG}」`);
  await expect(specialTagChip(page, NO_TAG)).toBeHidden();
  e2eLog.info("[step] 无标 chip 已消失（计数已刷新）");
});

test("图像主页：「无标」筛选下全选批量加标签，列表按筛选重载且 chip 消失", async ({
  page,
  app,
}) => {
  const first = await uploadImageWithPrompt(
    page,
    `e2e 无标全选 A ${Date.now()}`,
    app.mockImagePath,
  );
  const second = await uploadImageWithPrompt(
    page,
    `e2e 无标全选 B ${Date.now()}`,
    app.mockImagePath,
  );
  await gotoImagesPage(page);
  await expect(specialTagChip(page, NO_TAG)).toBeVisible();

  // 选中「无标」→ 全选 → 批量添加标签
  await specialTagChip(page, NO_TAG).click();
  await page.keyboard.press("Control+A");
  await page.getByRole("button", { name: "添加标签" }).click();
  const input = page.getByPlaceholder("标签名", { exact: true });
  await input.fill(TAG);
  await input.press("Enter");
  await expectToastAndDismiss(page, "已为 2 张图像添加标签");

  // 列表按当前筛选重载：两张无标卡消失、chip 消失（修复前卡片残留但全选选不中）
  await expect(specialTagChip(page, NO_TAG)).toBeHidden();
  // 按卡片 id 断言：提示词内容在提示词页的卡片里同样存在（KeepAlive 保留在 DOM），不能用文本
  await expect(cardById(page, first.imageId)).toHaveCount(0);
  await expect(cardById(page, second.imageId)).toHaveCount(0);

  // 清掉筛选后两张卡回来（已带新标签）
  await page.getByTitle("清除已选标签", { exact: true }).click();
  await expect(page.getByText(first.promptContent)).toBeVisible();
  await expect(page.getByText(second.promptContent)).toBeVisible();
  e2eLog.info("[step] 无标筛选下批量打标后列表已重载，清除筛选可见两张卡");
});

test("图像主页：「无标」筛选下拖拽加标签，列表按筛选重载且卡片消失", async ({ page, app }) => {
  const first = await uploadImageWithPrompt(
    page,
    `e2e 无标拖拽筛选 A ${Date.now()}`,
    app.mockImagePath,
  );
  const second = await uploadImageWithPrompt(
    page,
    `e2e 无标拖拽筛选 B ${Date.now()}`,
    app.mockImagePath,
  );
  // 先给第一张批量加 TAG（同时让筛选区出现 TAG，作为拖拽源）
  const input = await openBatchAddTagDialog(page, first.promptContent);
  await input.fill(TAG);
  await input.press("Enter");
  await expectToastAndDismiss(page, "已为 1 张图像添加标签");

  // 选中无标：只剩第二张
  await specialTagChip(page, NO_TAG).click();
  await expect(cardById(page, second.imageId)).toBeVisible();
  await expect(cardById(page, first.imageId)).toHaveCount(0);

  // 拖拽 TAG 到第二张
  await dragTagToCard(page, TAG, second.promptContent);
  await expectToastAndDismiss(page, `已添加标签「${TAG}」`);

  // 列表按筛选重载：第二张消失、无标 chip 消失（修复前卡片残留）
  await expect(specialTagChip(page, NO_TAG)).toBeHidden();
  await expect(cardById(page, second.imageId)).toHaveCount(0);

  // 清掉筛选后回来
  await page.getByTitle("清除已选标签", { exact: true }).click();
  await expect(cardById(page, second.imageId)).toBeVisible();
});

// 卡片上的**单张**收藏 / 安全切换（MediaCard 的按钮行）只把新对象写回列表，不重载列表——
// 因此也要显式重拉特殊计数（「收藏」「敏感」），否则 chip 停在旧值。两条用例对称覆盖两个主页。
// 卡片上的按钮是文字层的兄弟节点，故用 `cardById`（按条目 id 取卡片根）作作用域。

test("提示词主页卡片单张收藏：收藏计数随之刷新（chip 出现 / 消失）", async ({ page }) => {
  // 文件内前面的用例停在图像主页（用例间只 reload，不重置路由），先切回
  await gotoPromptsPage(page);
  const content = `e2e 卡片收藏 ${Date.now()}`;
  await createPromptViaDialog(page, content);
  await expect(specialTagChip(page, "收藏")).toBeHidden(); // 基线：尚未收藏任何条目
  e2eLog.info("[step] 基线：收藏 chip 不可见");

  const card = cardById(page, await findPromptIdByContent(page, content));
  // 卡面按钮走 role+exact：正文 <p title=内容> 含「收藏」字样时 getByTitle 会双命中
  await card.getByRole("button", { name: "收藏", exact: true }).click(); // 卡片不带 toast，直接看计数
  await expect(specialTagChip(page, "收藏")).toBeVisible(); // 修复前：计数没刷，chip 不出现

  await card.getByRole("button", { name: "取消收藏", exact: true }).click();
  await expect(specialTagChip(page, "收藏")).toBeHidden();
  e2eLog.info("[step] 卡片收藏 chip 随单张切换出现并消失");
});

test("图像主页卡片单张收藏：收藏计数随之刷新（chip 出现 / 消失）", async ({ page, app }) => {
  const { imageId } = await uploadImageWithPrompt(
    page,
    `e2e 卡片收藏图像 ${Date.now()}`,
    app.mockImagePath,
  );
  await expect(specialTagChip(page, "收藏")).toBeHidden();
  e2eLog.info("[step] 基线：收藏 chip 不可见");

  const card = cardById(page, imageId);
  await card.getByRole("button", { name: "收藏", exact: true }).click();
  await expect(specialTagChip(page, "收藏")).toBeVisible();

  await card.getByRole("button", { name: "取消收藏", exact: true }).click();
  await expect(specialTagChip(page, "收藏")).toBeHidden();
  e2eLog.info("[step] 卡片收藏 chip 随单张切换出现并消失");
});

// 「无向」＝未建立相似度向量（`vec IS NULL`）。它的计数同样只在主页重载时刷新，
// 而增量索引在设置悬浮层里完成——故这条也验证「设置关闭广播 → 活动页重载」这条链路。
test("提示词主页增量索引后：无向计数随之刷新（chip 消失）", async ({ page }) => {
  // 文件内前面的用例停在图像主页，先切回；此处库里的提示词都还没建向量
  await gotoPromptsPage(page);
  await expect(specialTagChip(page, NO_VEC)).toBeVisible();
  e2eLog.info("[step] 基线：无向 chip 可见（存在未建向量的提示词）");

  await runSimilarityIndex(page, "prompt");
  await closeSimilaritySettings(page);

  // 增量索引把全部待处理提示词建好向量 → 计数归零、chip 消失（刷新坏了则 chip 仍在）
  await expect(specialTagChip(page, NO_VEC)).toBeHidden();
  e2eLog.info("[step] 无向 chip 已消失（计数已刷新）");
});
