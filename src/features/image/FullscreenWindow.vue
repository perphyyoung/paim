<script setup lang="ts">
/**
 * 独立全屏查看窗口的根组件（`image-fullscreen` 窗口专用；主窗口走 App.vue，分流见 src/main.ts）。
 *
 * 主窗口全程不参与全屏状态：打开时它只发载荷（`open_image_fullscreen`），本窗口负责展示；
 * 关闭时本窗口隐藏（`close_image_fullscreen`）并聚焦主窗口 —— 主窗口连同详情弹窗原样露出，
 * 因此没有窗口还原过渡帧（历史问题与结论见 docs/lessons.md 第 18 节）。
 *
 * 载荷两条来路共用 `apply()`：首次创建靠 `mount_image_fullscreen` 拉取，复用窗口靠事件推送；
 * 应用并渲染完成后才 `show_image_fullscreen`，避免窗口先露面闪一下上一次的内容。
 */
import { nextTick, onMounted, onUnmounted, ref } from "vue";
import { commands, events, type ImageFullscreenPayload } from "@/bindings";
import { resolveImageSrc } from "@/features/image/api/detailCache";
import ImageFullscreenViewer from "./components/ImageFullscreenViewer.vue";
import { log } from "@/utils/logger";

const items = ref<ImageFullscreenPayload["items"]>([]);
const start0basedIndex = ref(0);
// 每次载荷换新 key：强制重建查看器，跨次打开不残留上一次的 src/标签缓存与缩放
const seq = ref(0);

let unlisten: (() => void) | null = null;

async function apply(payload: ImageFullscreenPayload) {
  items.value = payload.items;
  start0basedIndex.value = payload.index;
  seq.value += 1;
  await nextTick(); // 等新列表渲染完再露面
  await commands.showImageFullscreen();
}

onMounted(async () => {
  // 先挂监听再取载荷：复用窗口的推送不丢，首次创建的载荷由 mount 返回
  unlisten = await events.imageFullscreenOpened.listen((e) => void apply(e.payload));
  try {
    await apply(await commands.mountImageFullscreen());
  } catch (e) {
    log.error("[fullscreen] 取载荷失败", String(e));
    await commands.closeImageFullscreen().catch(() => {});
  }
});
onUnmounted(() => unlisten?.());

/// 模板内联箭头函数会触发 vue-tsc 3 对导入绑定误判（报 `.value` 不存在），改为 script 函数
function openDetail(id: string) {
  void commands.openImageDetailFromFullscreen(id);
}

async function close() {
  try {
    await commands.closeImageFullscreen();
  } catch (e) {
    log.error("[fullscreen] 关闭失败", String(e));
  }
}

// 名称与标签都按 id 惰性补：载荷里的名称只覆盖「详情弹窗已加载的块」，而顺序快照是全量 id，
// 跳到未加载的条目（如大库里的第 700+ 项）时载荷没名称，必须在这里按 id 取回来，否则左上角只剩占位「—」。
async function resolveMeta(id: string) {
  const [card, tags] = await Promise.all([
    commands.imageCardsByIds([id]).then((cards) => cards[0]),
    commands.getItemTags("image", id),
  ]);
  return {
    name: card?.file_name,
    tags: tags.map((t) => t.name),
    // ImageCard 已带这些字段（详情页同源），信息条直接复用，无需额外请求
    remark: card?.remark ?? "",
    width: card?.width ?? 0,
    height: card?.height ?? 0,
    fileSize: card?.file_size ?? 0,
  };
}
</script>

<template>
  <!-- 开场 0-based 数组下标（来自跨窗口载荷） -->
  <ImageFullscreenViewer
    v-if="items.length"
    :key="seq"
    :items="items"
    :start0based-index="start0basedIndex"
    :resolve-src="resolveImageSrc"
    :resolve-meta="resolveMeta"
    @close="close"
    @open-detail="openDetail"
  />
</template>
