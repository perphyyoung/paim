import { ref, watch } from "vue";

/** 选择器共用的搜索 / 标签 / 排序状态；筛选变化时清空选择并防抖重载。 */
export function usePickerQuery(opts: {
  onChange: () => void;
  onFilterChange?: () => void;
  initialSortBy?: string;
}) {
  const keyword = ref("");
  const tag = ref("");
  const sortBy = ref(opts.initialSortBy ?? "updatedAt");
  const desc = ref(true);
  const tags = ref<string[]>([]);

  let reloadTimer: ReturnType<typeof setTimeout> | undefined;

  function cancel(): void {
    if (reloadTimer) clearTimeout(reloadTimer);
    reloadTimer = undefined;
  }

  watch(
    [keyword, tag, sortBy, desc],
    () => {
      opts.onFilterChange?.();
      cancel();
      reloadTimer = setTimeout(() => opts.onChange(), 300);
    },
    { flush: "sync" },
  );

  return { keyword, tag, sortBy, desc, tags, cancel };
}
