<script setup lang="ts">
/**
 * 相似度设置页帮助浮层：主页搜索同款 HelpPopoverShell，内容只收附加说明。
 * 页面本体只保留参数控件、状态与必要操作；z 层需高于 PanelShell（128）。
 */
import HelpPopoverShell from "@/components/HelpPopoverShell.vue";
import { ModalZ } from "@/utils/modalZ";
</script>

<template>
  <HelpPopoverShell
    panel-id="similarity-settings-help-panel"
    label="相似度设置说明"
    :z-index="ModalZ.panelShellChild"
    stop-outside-click
  >
    <h4 class="mb-1 text-[13px] font-medium text-gray-200">服务与连通性</h4>
    <ul class="list-disc space-y-0.5 pl-4 text-gray-400">
      <li>
        图像与提示词共用同一个本地 embedding 服务；默认地址
        <code class="text-gray-300">http://127.0.0.1:8080</code>。
      </li>
      <li>
        服务启动需带
        <code class="text-gray-300">--embeddings --pooling last -b 1024 -ub 1024</code>。
      </li>
      <li>「测试」只检查地址上的服务是否可用，不改索引状态；结果同时进 Toast 与地址下方状态行。</li>
    </ul>

    <h4 class="mb-1 mt-3 text-[13px] font-medium text-gray-200">索引并发</h4>
    <ul class="list-disc space-y-0.5 pl-4 text-gray-400">
      <li>并发数范围 1~8，两类索引共用；不要超过服务端 <code class="text-gray-300">-np</code>。</li>
      <li>图像侧先预处理为 JPEG，受服务端编码 CPU 限制，开满收益有限。</li>
    </ul>

    <h4 class="mb-1 mt-3 text-[13px] font-medium text-gray-200">索引方式</h4>
    <ul class="list-disc space-y-0.5 pl-4 text-gray-400">
      <li>图像先转成「JPEG + 长边 1024」再送服务；服务端不认 webp。</li>
      <li>提示词只对 content 计算向量，标题 / 翻译 / 备注不参与。</li>
      <li>增量索引只补未建立向量的条目；全量重建会先清空再重算；清空只删向量，不删原数据。</li>
    </ul>

    <h4 class="mb-1 mt-3 text-[13px] font-medium text-gray-200">维度冲突</h4>
    <ul class="list-disc space-y-0.5 pl-4 text-gray-400">
      <li>检索只用与查询向量同维度的向量，其余会被排除并计入结果页的「向量不可用」提醒。</li>
      <li>换过 embedding 模型后，先清掉旧维度再点「增量索引」，不必整表全量重建。</li>
      <li>混维时增量索引会直接终止；原因保留在页面反馈槽，不只出现在一次性 Toast 里。</li>
    </ul>

    <h4 class="mb-1 mt-3 text-[13px] font-medium text-gray-200">任务与结果</h4>
    <ul class="list-disc space-y-0.5 pl-4 text-gray-400">
      <li>索引任务在后端继续，可离开本页；回来后进度与剩余时间会恢复显示。</li>
      <li>结果页每栏独立设置返回条数与相似度阈值，同模态与跨模态分布不同。</li>
    </ul>
  </HelpPopoverShell>
</template>
