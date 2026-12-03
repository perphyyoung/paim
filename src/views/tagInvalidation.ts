// 标签写入后的统一失效：本侧详情标签缓存 + 对侧详情快照。
//
// 收口原因：标签改名 / 合并 / 删除 / 主页拖拽 / 批量添加都会同时影响「本侧详情里的标签」
// 与「对侧详情里的标签名」，两侧数据来源不同（imageTagsCache / promptTagsCache 与
// relatedImagesCache / relatedPromptsCache），分散在页面里写容易漏（曾漏过 imageTagsCache）。
import { imageTagsCache } from "@/features/image/api/detailCache";
import { promptTagsCache } from "@/features/prompt/api/tagCache";
import { invalidateTagCandidates } from "@/features/tag/useTagCandidates";
import {
  invalidateImageSidePromptSnapshots,
  invalidatePromptSideImageSnapshots,
} from "./detailEntityInvalidation";

/** `domain` 是「发起变更的标签域」，清的是本侧详情标签缓存 + 对侧详情快照。 */
export function invalidateAfterTagAdd(domain: "image" | "prompt"): void {
  if (domain === "image") {
    imageTagsCache.clear();
    invalidatePromptSideImageSnapshots();
  } else {
    promptTagsCache.clear();
    invalidateImageSidePromptSnapshots();
  }
}

/** 标签管理还会改名 / 合并 / 删除标签名，所以额外作废自动完成候选。 */
export function invalidateAfterTagManager(domain: "image" | "prompt"): void {
  invalidateTagCandidates();
  invalidateAfterTagAdd(domain);
}
