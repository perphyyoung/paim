/**
 * 二级跳转（嵌套详情里的「查看图像详情」/「编辑提示词」入口）。
 *
 * 设计约束（槽位模型见 docs/开发经验.md 第 5 节）：
 * - 第 0 层（从主页打开的原始详情）**永不被替换**；
 * - 嵌套的图像 / 提示词**各至多一个槽**：入口点到的目标落进对应槽（已有内容即替换，不叠新层）；
 * - 层数恒 ≤ 3，且换槽后**内容确实换新**（不能停在旧 id / 显示「无图像」，历史坑见 docs/lessons.md 第 25 节）。
 *
 * 放开前这两个入口在嵌套态是 `:disabled` + `title="禁止二级跳转"`，故两条用例都会红在 `toBeEnabled()`。
 * 两条用例分别走两个方向：① 提示词主页（图像槽 → 编辑提示词 → 再看另一张图）；② 图像主页（提示词槽 → 查看图像详情）。
 *
 * 定位口径（AGENTS.md 的 e2e 语义化规则）：`.first()` / `.nth(n)` 只用在**顺序本身有含义**处 ——
 * 层叠详情的 DOM 顺序（底部原始详情在最前）与多张关联图的格序（第 n 张）；其余一律语义定位。
 * 内容图一律 `getByRole("img")`：详情里的索引状态图标是 `role="status"`（VecStatusIcon），不会混进来。
 */
import { expect } from "@playwright/test";
import {
  closeDetail,
  createPromptViaDialog,
  expectToastAndDismiss,
  gotoPromptsPage,
  openImageDetail,
  openPromptDetail,
  test,
  uploadImageWithPrompt,
  writePng,
} from "./e2e-helpers";
import { e2eLog } from "./e2e-logger";

test("二级跳转（提示词主页）：嵌套图像详情可「编辑提示词」，再点关联图只换槽、底部不动", async ({
  page,
  app,
}) => {
  const content = `e2e 二级跳转 ${Date.now()}`;
  await createPromptViaDialog(page, content);
  const bottom = await openPromptDetail(page, content);

  // 关联两张图（用于后面的「换槽」断言）：每次导入前覆写 mock 图内容 —— 同 md5 会被判
  // 「重复导入」只关联同一张，撑不到两张（对齐 e2e/12 的写法）
  for (let i = 0; i < 2; i++) {
    writePng(app.mockImagePath);
    await bottom.getByRole("button", { name: "从外界导入图像", exact: true }).click();
    await expectToastAndDismiss(page, "已导入并关联 1 张图像");
  }
  await expect(bottom.getByText("关联图像（2）", { exact: true })).toBeVisible();
  await expect(bottom.getByRole("img")).toHaveCount(2);
  e2eLog.info("[step] 底部提示词详情已关联 2 张图像");

  // 第 1 层：底部详情的缩略图 →「查看图像详情」（既有入口；按钮 group-hover 才可见，先 hover）
  await bottom.getByRole("img").first().hover();
  await bottom.getByTitle("查看图像详情", { exact: true }).first().click();
  const imageSlot = page.getByRole("dialog", { name: "图像详情" });
  await expect(imageSlot).toHaveCount(1);
  e2eLog.info("[step] 第 1 层：嵌套图像详情（图像槽）已打开");

  // 二级跳转 ①：嵌套图像详情里的「编辑提示词」——放开前是 disabled + title「禁止二级跳转」
  const editBtn = imageSlot.getByTitle("编辑提示词", { exact: true });
  await expect(editBtn).toBeEnabled();
  await editBtn.click();
  const promptDetails = page.getByRole("dialog", { name: "提示词详情" });
  await expect(promptDetails).toHaveCount(2); // 底部 + 嵌套提示词槽
  await expect(bottom.getByText(content, { exact: true }).first()).toBeVisible(); // 底部未被替换
  e2eLog.info("[step] 二级跳转①：嵌套提示词槽已打开，底部详情不动");

  // 二级跳转 ②：在嵌套提示词槽里对**另一张**关联图点「查看图像详情」→ 换掉图像槽，不新增层
  const nestedPrompt = promptDetails.nth(1);
  const srcBefore = await imageSlot.getByRole("img").first().getAttribute("src");
  await nestedPrompt.getByRole("img").nth(1).hover();
  await nestedPrompt.getByTitle("查看图像详情", { exact: true }).nth(1).click();
  await expect(page.getByRole("dialog", { name: "图像详情" })).toHaveCount(1); // 仍是 1 个图像槽
  await expect(imageSlot.getByText("无图像", { exact: true })).toBeHidden();
  await expect(imageSlot.getByRole("img").first()).not.toHaveAttribute("src", srcBefore ?? "");
  await expect(promptDetails).toHaveCount(2); // 层数上限：底部 1 + 图像槽 1 + 提示词槽 1
  e2eLog.info("[step] 二级跳转②：图像槽已替换为新图（未新增层，内容已换新）");

  // 自顶向下关闭：**最后挂载 / 重建的槽在最上**（二级跳转②换 key 重建了图像槽 → 它盖在提示词槽之上），
  // 顺序反了会被上层遮罩拦下 → 关完底部详情应原样
  await closeDetail(page.getByRole("dialog", { name: "图像详情" }).first());
  await closeDetail(promptDetails.nth(1));
  await expect(bottom.getByText(content, { exact: true }).first()).toBeVisible();
  await closeDetail(bottom);
  e2eLog.info("[step] 逐层关闭后，底部详情仍是原提示词");
});

test("二级跳转（图像主页）：嵌套提示词详情可「查看图像详情」，图像槽渲染出图且底部不动", async ({
  page,
  app,
}) => {
  const promptContent = `e2e 二级跳转图像 ${Date.now()}`;
  await uploadImageWithPrompt(page, promptContent, app.mockImagePath);
  const bottom = await openImageDetail(page, promptContent);
  await expect(page.getByRole("dialog", { name: "图像详情" })).toHaveCount(1);
  e2eLog.info("[step] 底部图像详情已打开（第 0 层）");

  // 二级跳转 ①：底部图像详情的「编辑提示词」→ 嵌套提示词槽（该入口在底层本来就可用）
  const editBtn = bottom.getByTitle("编辑提示词", { exact: true });
  // 可见文案也钉住：左上这枚入口叫「编辑提示词」，与右侧图像自身的「编辑」区分（图标已去掉）
  await expect(editBtn).toHaveText("编辑提示词");
  await expect(editBtn).toBeEnabled();
  await editBtn.click();
  const promptSlot = page.getByRole("dialog", { name: "提示词详情" });
  await expect(promptSlot).toHaveCount(1);
  await expect(page.getByRole("dialog", { name: "图像详情" })).toHaveCount(1); // 图像槽尚未打开
  e2eLog.info("[step] 二级跳转①：嵌套提示词槽已打开");

  // 二级跳转 ②：嵌套提示词槽里的「查看图像详情」——放开前是 disabled + title「禁止二级跳转」
  await promptSlot.getByRole("img").first().hover(); // 入口按钮 group-hover 才可见
  const viewImageBtn = promptSlot.getByTitle("查看图像详情", { exact: true });
  await expect(viewImageBtn).toBeEnabled();
  await viewImageBtn.click();
  const imageSlot = page.getByRole("dialog", { name: "图像详情" }).nth(1);
  await expect(page.getByRole("dialog", { name: "图像详情" })).toHaveCount(2); // 底部 + 图像槽
  await expect(imageSlot.getByText("无图像", { exact: true })).toBeHidden();
  await expect(imageSlot.getByRole("img").first()).toHaveAttribute("src", /asset\.localhost/);
  await expect(bottom.getByText(promptContent, { exact: true }).first()).toBeVisible(); // 底部未被替换
  e2eLog.info("[step] 二级跳转②：图像槽已打开且渲染出图（底部详情未动）");

  // 自顶向下关闭：图像槽是二级跳转②才挂载的 → 在最上，先关它（见上一条用例的注释）→ 底部详情原样
  await closeDetail(page.getByRole("dialog", { name: "图像详情" }).nth(1));
  await closeDetail(promptSlot);
  await expect(bottom).toBeVisible();
  await closeDetail(bottom);
  e2eLog.info("[step] 逐层关闭后，底部图像详情仍在");
});

// —— 三级链路的第三跳：目标**已在某个槽里**时必须把它抬到最上 ——
// 槽位按挂载顺序叠放（同一层，后挂载的在上）。若第三跳的目标已被另一类槽持有，只是「赋值同一个 id」
// → 槽的 `:key` 不变、不重建、也不置顶 → 它仍被上方的槽盖住：按钮没置灰却「点了没反应」。
// 断言用「能否直接关掉目标槽」：它在上面时关闭钮的可点性成立，被遮罩压住的则被拦下（修复前 timeout）。

test("三级链路（图像→提示词→图像）：第三跳目标已在槽里时应置顶，而不是点了没反应", async ({
  page,
  app,
}) => {
  const promptContent = `e2e 三级置顶 ${Date.now()}`;
  await uploadImageWithPrompt(page, promptContent, app.mockImagePath); // 1 张图 + 关联 1 条提示词
  const bottom = await openImageDetail(page, promptContent);

  // 第 1 层：底部图像详情「编辑提示词」→ 嵌套提示词槽（就是这张图关联的那条）
  await bottom.getByTitle("编辑提示词", { exact: true }).click();
  const promptSlot = page.getByRole("dialog", { name: "提示词详情" });
  await expect(promptSlot).toHaveCount(1);

  // 第 2 层：嵌套提示词槽「查看图像详情」→ 图像槽（同一张图，但槽是独立实例）
  await promptSlot.getByRole("img").first().hover(); // 入口按钮 group-hover 才可见
  await promptSlot.getByTitle("查看图像详情", { exact: true }).first().click();
  const imageSlot = page.getByRole("dialog", { name: "图像详情" }).nth(1);
  await expect(page.getByRole("dialog", { name: "图像详情" })).toHaveCount(2); // 底部 + 图像槽
  e2eLog.info("[step] 三级链路就位：底部图像详情 / 提示词槽 / 图像槽");

  // 第三跳：图像槽「编辑提示词」→ 目标提示词已在提示词槽里 → 应把它抬到最上
  await imageSlot.getByTitle("编辑提示词", { exact: true }).click();
  await expect(promptSlot).toBeVisible();
  await closeDetail(promptSlot); // 修复前：提示词槽被图像槽的遮罩压住 → 关闭钮点不到（timeout）
  e2eLog.info("[step] 提示词槽已置顶（可直接操作其关闭钮）");

  await closeDetail(imageSlot);
  await closeDetail(bottom);
});

test("三级链路（提示词→图像→提示词）：第三跳目标已在槽里时应置顶，而不是点了没反应", async ({
  page,
  app,
}) => {
  const content = `e2e 三级置顶反向 ${Date.now()}`;
  await gotoPromptsPage(page); // 上一条用例把应用留在了图像主页，回到提示词主页再建
  await createPromptViaDialog(page, content);
  const bottom = await openPromptDetail(page, content);
  writePng(app.mockImagePath); // 每次导入前覆写：同 md5 会被判「重复导入」
  await bottom.getByRole("button", { name: "从外界导入图像", exact: true }).click();
  await expectToastAndDismiss(page, "已导入并关联 1 张图像");

  // 第 1 层：底部提示词详情「查看图像详情」→ 图像槽
  await bottom.getByRole("img").first().hover();
  await bottom.getByTitle("查看图像详情", { exact: true }).first().click();
  const imageSlot = page.getByRole("dialog", { name: "图像详情" });
  await expect(imageSlot).toHaveCount(1);

  // 第 2 层：图像槽「编辑提示词」→ 提示词槽（内容与底部同一条，槽是独立实例）
  await imageSlot.getByTitle("编辑提示词", { exact: true }).click();
  const promptSlot = page.getByRole("dialog", { name: "提示词详情" }).nth(1);
  await expect(page.getByRole("dialog", { name: "提示词详情" })).toHaveCount(2); // 底部 + 提示词槽

  // 第三跳：提示词槽「查看图像详情」→ 目标那张图已在图像槽里 → 应把图像槽抬到最上
  await promptSlot.getByRole("img").first().hover();
  await promptSlot.getByTitle("查看图像详情", { exact: true }).first().click();
  await expect(imageSlot).toBeVisible();
  await closeDetail(imageSlot); // 修复前：图像槽被提示词槽的遮罩压住 → 关闭钮点不到（timeout）
  e2eLog.info("[step] 图像槽已置顶（可直接操作其关闭钮）");

  await closeDetail(promptSlot);
  await closeDetail(bottom);
});

// —— 嵌套详情里的内容变化：宿主 / 主页的同步**不得自激** ——
// 一次内容变化（保存 / 换图 / 安全联动…）会走 `reportChanged()` → `revision++`，而**宿主详情与嵌套详情都订阅
// 这个信号**做各自的同步。约束是：订阅者只能重拉自己的数据，**不得反向播报同一信号**——
// 嵌套提示词详情曾在 revision 变化时也 `notifyUpdated()`（→ `emit("updated")` → 槽位再 `reportChanged()`）
// 于是「一次保存」进入自持循环：dev 报 `Maximum recursive updates exceeded in component <ImageDetailModal>`，
// release 因**递归守卫只在 dev 构建编译进去**而表现为界面直接卡死（见 docs/lessons.md 第 31 节）。
test("嵌套提示词详情内保存：宿主同步不得自激（保存能完成、界面仍可操作）", async ({
  page,
  app,
}) => {
  const promptContent = `e2e 嵌套保存不自激 ${Date.now()}`;
  await uploadImageWithPrompt(page, promptContent, app.mockImagePath);
  const bottom = await openImageDetail(page, promptContent);

  // 第 1 层：底部图像详情「编辑提示词」→ 嵌套提示词槽
  await bottom.getByTitle("编辑提示词", { exact: true }).click();
  const promptSlot = page.getByRole("dialog", { name: "提示词详情" });
  await expect(promptSlot).toHaveCount(1);
  await promptSlot.getByTitle("编辑", { exact: true }).click();
  await expect(promptSlot.getByRole("button", { name: "保存", exact: true })).toBeVisible();

  // 改一个字符再保存：只有「内容确实变化」才触发 revision 广播（未建立向量 → 不弹失效确认）
  const box = promptSlot.getByLabel("提示词内容", { exact: true }); // 编辑态「内容」多行框（带 aria-label，语义定位）
  await box.click();
  await box.press("End");
  await box.type("x");
  await promptSlot.getByRole("button", { name: "保存", exact: true }).click();
  // 自激时主线程被 render job 占满 → toast 永不出现，这里必然超时（生产/调试构建都没有递归守卫）
  await expectToastAndDismiss(page, "已保存");
  e2eLog.info("[step] 保存完成且界面仍响应");

  // 保存后宿主仍能操作：嵌套槽可关、底部详情可关（自激时连关闭钮都点不动）
  await closeDetail(promptSlot);
  await closeDetail(bottom);
  e2eLog.info("[step] 逐层关闭正常，宿主未被自激拖死");
});

// —— 反向（嵌套图像实例）：同一条 `emit("update")` 在嵌套态会回投 revision ——
// 图像详情的 revision 订阅回调里有 `emit("update")`：宿主的接收方是页面（不回投 revision，安全），
// 但**嵌套图像实例**的接收方是槽位（`@update="reportChanged()"` → revision++）→ 与提示词侧同构的自激。
// 触发只需一次内容变化：在嵌套图像详情里点一次收藏（收藏/安全/改文件名走的都是 `emit("update")` 这条通路）。
test("嵌套图像详情内切换收藏：宿主同步不得自激（操作能完成、界面仍可操作）", async ({
  page,
  app,
}) => {
  const promptContent = `e2e 嵌套图像不自激 ${Date.now()}`;
  await gotoPromptsPage(page); // 上一条用例把应用留在了图像主页，本用例的入口在提示词主页
  await createPromptViaDialog(page, promptContent);
  const bottom = await openPromptDetail(page, promptContent);
  // 关联 1 张图：用来打开嵌套图像详情（叠加层入口）
  writePng(app.mockImagePath);
  await bottom.getByRole("button", { name: "从外界导入图像", exact: true }).click();
  await expectToastAndDismiss(page, "已导入并关联 1 张图像");

  // 第 1 层：底部提示词详情「查看图像详情」→ 嵌套图像槽（入口按钮 group-hover 才可见，先 hover）
  await bottom.getByRole("img").first().hover();
  await bottom.getByTitle("查看图像详情", { exact: true }).first().click();
  const imageSlot = page.getByRole("dialog", { name: "图像详情" });
  await expect(imageSlot).toHaveCount(1);
  e2eLog.info("[step] 嵌套图像槽已打开");

  // 收藏：自激时主线程被 render job 占满 → aria-pressed 翻转都不会发生 → 必超时
  const favoriteBtn = imageSlot.getByRole("button", { name: "收藏", exact: true });
  await imageSlot.getByTitle("收藏", { exact: true }).click();
  await expect(favoriteBtn).toHaveAttribute("aria-pressed", "true", { timeout: 5_000 });
  await expectToastAndDismiss(page, "已收藏");
  e2eLog.info("[step] 嵌套图像槽：收藏完成且界面仍响应");

  // 收藏回切，避免影响同文件后续用例的主页计数断言
  await imageSlot.getByTitle("取消收藏", { exact: true }).click();
  await expect(favoriteBtn).toHaveAttribute("aria-pressed", "false", { timeout: 5_000 });
  await expectToastAndDismiss(page, "已取消收藏");

  await closeDetail(imageSlot);
  await closeDetail(bottom);
  e2eLog.info("[step] 逐层关闭正常");
});
