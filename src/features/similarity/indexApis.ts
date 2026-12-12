/**
 * 两类索引的命令 / 事件 / 文案契约：设置页的索引面板与全局索引任务控制器共用。
 * 控制器必须在设置面板关闭后继续显示进度，所以 API 定义不放在 SFC 内。
 */
import { commands, events } from "@/bindings";
import { useSimilaritySettings } from "./settings";
import type { IndexPanelApi } from "./indexPanel";

// 服务级参数（地址 / 并发）取 image 这一份即可：两类索引共用同一服务
const { baseUrl, concurrency } = useSimilaritySettings("image");

/// 图像侧索引面板：以图搜图的向量（预处理成 JPEG 后送服务）
export const imageApi: IndexPanelApi = {
  kind: "image",
  title: "图像向量索引",
  label: "图像",
  unit: "张",
  hint: "图像会先转成「JPEG + 长边 1024」再送服务（服务端不认 webp）",
  rebuildHint: "预处理规则",
  clearHint: "图像文件、标签、提示词关联都不受影响",
  pageKey: "images",
  status: () => commands.similarityStatus(),
  progress: () => commands.similarityIndexProgress(),
  listen: (cb) => events.similarityIndexProgress.listen((e) => cb(e.payload)),
  index: (mode) => commands.indexImageEmbeddings(baseUrl.value, mode, concurrency.value),
  cancel: () => commands.cancelImageIndex(),
  pause: () => commands.pauseImageIndex(),
  resume: () => commands.resumeImageIndex(),
  clear: () => commands.clearImageEmbeddings(),
  clearDim: (dim) => commands.clearImageEmbeddingsByDim(dim),
};

/// 提示词侧索引面板：只对提示词内容计算向量，走同一服务的文本通路
export const promptApi: IndexPanelApi = {
  kind: "prompt",
  title: "提示词向量索引",
  label: "提示词",
  unit: "条",
  hint: "只对提示词内容（content）计算向量，标题 / 翻译 / 备注不参与",
  rebuildHint: "内容口径",
  clearHint: "提示词、关联图像与标签都不受影响",
  pageKey: "prompts",
  status: () => commands.promptEmbeddingStatus(),
  progress: () => commands.promptIndexProgress(),
  listen: (cb) => events.promptIndexProgress.listen((e) => cb(e.payload)),
  index: (mode) => commands.indexPromptEmbeddings(baseUrl.value, mode, concurrency.value),
  cancel: () => commands.cancelPromptIndex(),
  pause: () => commands.pausePromptIndex(),
  resume: () => commands.resumePromptIndex(),
  clear: () => commands.clearPromptEmbeddings(),
  clearDim: (dim) => commands.clearPromptEmbeddingsByDim(dim),
};
