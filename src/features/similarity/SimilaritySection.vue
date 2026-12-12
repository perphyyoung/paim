<script setup lang="ts">
// 设置页「相似度」区块：服务级参数（地址 / 并发，图像与提示词共用同一服务）+ 两个索引分组
// （图像相似度、提示词相似度），每组 = 一个启用开关 + 一个索引面板（SimilarityIndexPanel.vue）。
// 检索参数（条数上限 / 相似度阈值）只服务「查询」场景，放在合并后的结果页里
// （SimilarSearchModal.vue：左图像 / 右提示词两栏，各有一套阈值）。
import { ref } from "vue";
import { commands } from "@/bindings";
import { useToast } from "@/components/useToast";
import SimilarityIndexPanel from "./SimilarityIndexPanel.vue";
import { imageApi, promptApi } from "./indexApis";
// 服务级（地址 / 并发）取自 image 这一份即可：两类索引共用同一服务
import { CONCURRENCY_RANGE, useSimilaritySettings } from "./settings";

const { showToast } = useToast();
const { baseUrl, concurrency, setBaseUrl, setConcurrency } = useSimilaritySettings("image");

const serviceText = ref("");
const testing = ref(false);

async function testService() {
  testing.value = true;
  serviceText.value = "";
  try {
    const info = await commands.embeddingServiceInfo(baseUrl.value);
    serviceText.value = `已连接：${info.model}（维度 ${info.dim}，视觉塔${info.vision ? "已加载" : "未加载"}）`;
    showToast("embedding 服务可用", "success");
  } catch (e) {
    serviceText.value = String(e);
    showToast("无法连接 embedding 服务", "error");
  } finally {
    testing.value = false;
  }
}
</script>

<template>
  <h3 class="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">
    embedding 服务（图像与提示词共用）
  </h3>
  <dl class="divide-y divide-gray-700">
    <div class="flex items-center justify-between gap-3 py-3">
      <dt class="min-w-0 text-gray-400">embedding 服务地址</dt>
      <div class="flex shrink-0 items-center gap-2">
        <input
          :value="baseUrl"
          type="text"
          aria-label="embedding 服务地址"
          class="w-56 rounded border bg-gray-800 px-2 py-1 text-sm text-gray-200 border-gray-600"
          @change="setBaseUrl(($event.target as HTMLInputElement).value)"
        />
        <button
          type="button"
          class="rounded border px-3 py-1 text-sm transition-colors border-gray-600 text-gray-200 hover:bg-gray-700 disabled:opacity-50"
          :disabled="testing"
          title="测试连通性"
          @click="testService"
        >
          测试
        </button>
      </div>
    </div>

    <!-- 固定一行状态槽：测试前后都不改变面板高度；长错误用 title 看全文 -->
    <div class="h-6 py-1">
      <p
        v-if="serviceText"
        class="truncate text-xs text-gray-500"
        :title="serviceText"
        role="status"
      >
        {{ serviceText }}
      </p>
    </div>

    <div class="flex items-center justify-between gap-3 py-3">
      <dt class="min-w-0 text-gray-400">索引并发数</dt>
      <input
        :value="concurrency"
        type="number"
        :min="CONCURRENCY_RANGE.min"
        :max="CONCURRENCY_RANGE.max"
        aria-label="索引并发数"
        :title="`范围 ${CONCURRENCY_RANGE.min}~${CONCURRENCY_RANGE.max}，详见右上说明`"
        class="w-24 shrink-0 rounded border bg-gray-800 px-2 py-1 text-sm text-gray-200 border-gray-600"
        @change="setConcurrency(Number(($event.target as HTMLInputElement).value))"
      />
    </div>
  </dl>

  <h3 class="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">图像相似度</h3>
  <dl class="divide-y divide-gray-700">
    <SimilarityIndexPanel :api="imageApi" />
  </dl>

  <h3 class="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">
    提示词相似度
  </h3>
  <dl class="divide-y divide-gray-700">
    <SimilarityIndexPanel :api="promptApi" />
  </dl>
</template>
