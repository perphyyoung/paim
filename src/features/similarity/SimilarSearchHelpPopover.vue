<script setup lang="ts">
/**
 * 相似结果页帮助浮层：主页搜索同款 HelpPopoverShell，只替换内容为结果页说明。
 * 非查询源的常驻说明都收在这里；结果页只保留状态、控件与查询源。
 */
import HelpPopoverShell from "@/components/HelpPopoverShell.vue";

const emit = defineEmits<{ (e: "open"): void; (e: "close"): void }>();
</script>

<template>
  <HelpPopoverShell
    panel-id="similar-help-panel"
    label="相似结果说明"
    stop-outside-click
    @open="emit('open')"
    @close="emit('close')"
  >
    <h4 class="mb-1 text-[13px] font-medium text-gray-200">两栏说明</h4>
    <ul class="list-disc space-y-0.5 pl-4 text-gray-400">
      <li>本页用查询源的同一向量检索：左栏相似图像，右栏相似提示词；跨模态直接比余弦。</li>
      <li>两栏的条数、阈值、重置与重查互相独立：同模态与跨模态的余弦分布不同。</li>
    </ul>

    <h4 class="mb-1 mt-3 text-[13px] font-medium text-gray-200">参数与重查</h4>
    <ul class="list-disc space-y-0.5 pl-4 text-gray-400">
      <li>每栏改完条数或阈值后，点本栏「重查」才生效并记住；「重置」恢复默认。</li>
      <li>没有达到阈值时，调低该栏阈值后点该栏「重查」。</li>
      <li>
        检索失败时，到「相似度设置」用「测试」确认本地 embedding
        服务的地址与状态；服务未启动不影响其余功能。
      </li>
    </ul>

    <h4 class="mb-1 mt-3 text-[13px] font-medium text-gray-200">空结果与向量不可用</h4>
    <ul class="list-disc space-y-0.5 pl-4 text-gray-400">
      <li>「向量不可用」包含未建立向量与维度不一致两类，需到「相似度设置」处理。</li>
      <li>这类条目不参与打分；提醒条数随本次检索一起返回，与是否达到阈值无关。</li>
    </ul>

    <h4 class="mb-1 mt-3 text-[13px] font-medium text-gray-200">结果与关闭</h4>
    <ul class="list-disc space-y-0.5 pl-4 text-gray-400">
      <li>点结果会在本页之上打开对应详情，本页保留；关掉详情即回到这里。</li>
      <li>查询源为提示词时，提示词结果卡右上「合并提示词」可点；源为图像时该图标禁用。</li>
      <li>本页需点 ✕ / 遮罩 / Esc 显式关闭；帮助浮层打开时 Esc 先关帮助。</li>
    </ul>
  </HelpPopoverShell>
</template>
