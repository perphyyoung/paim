import { computed, type Ref, ref, watch } from "vue";

interface IdItem {
  id: string;
}

/**
 * 详情浏览状态：以「进入详情时的顺序快照」定位当前项。
 * 详情停留期间，计数/前后导航按旧顺序走，不随列表重排漂移；
 * 列表顺序的重新同步由父组件在关闭详情时触发。
 * 供提示词/图像等详情组件共用。
 *
 * 以 **位置（0-based index）为主键**：快照允许重复 id（笔记正文同一引用出现多次），
 * 若用 id 反查 indexOf 会停在首次出现处，重复项之间翻页会死循环。currentId 退化为派生值。
 *
 * **命名口径**（名字自带基数，不用猜）：
 * - 跨组件一律用 **1-based 序号**：`current1basedIndex` / `totalCount` / `jumpTo1basedIndex`；
 * - **0-based 数组下标**一律带 `0based`：`current0basedIndex` / `initBy0basedIndex`，
 *   只给确实需要下标的地方用（换块补齐 `ensure-index`、查看器开场下标、预取邻居）。
 */
export function useDetailSnapshot<T extends IdItem>(getItems: () => T[], order: Ref<string[]>) {
  /** 当前快照下标；-1 = 尚未定位（order 为空或还没 init） */
  const currentIndex = ref(-1);

  // 列表收缩（如软删补位）后把下标夹回合法范围，避免停在越界位置。
  watch(
    () => order.value.length,
    (n) => {
      if (n === 0) currentIndex.value = -1;
      else if (currentIndex.value >= n) currentIndex.value = n - 1;
    },
  );

  /** 当前项的 id（派生，只读）；未定位或越界时为空串 */
  const currentId = computed(() =>
    currentIndex.value < 0 ? "" : (order.value[currentIndex.value] ?? ""),
  );
  const current = computed<T | null>(() => {
    const id = currentId.value;
    return id ? (getItems().find((i) => i.id === id) ?? null) : null;
  });
  /** 当前项的 0-based 快照下标；未定位时为 -1 */
  const current0basedIndex = computed(() => currentIndex.value);
  /** 当前项的 1-based 序号（界面与导航胶囊用）；未定位时兜底为 1 */
  const current1basedIndex = computed(() => Math.max(1, currentIndex.value + 1));
  /** 快照总条数（界面显示 `/ N` 用） */
  const totalCount = computed(() => order.value.length);

  function nav(step: number) {
    const n = order.value.length;
    if (n === 0) return;
    if (currentIndex.value < 0) {
      currentIndex.value = 0;
      return;
    }
    currentIndex.value = Math.min(n - 1, Math.max(0, currentIndex.value + step));
  }

  /** 跳到快照第一个 */
  function goFirst() {
    if (order.value.length === 0) return;
    currentIndex.value = 0;
  }
  /** 跳到快照最后一个 */
  function goLast() {
    const n = order.value.length;
    if (n === 0) return;
    currentIndex.value = n - 1;
  }

  /** 跳到快照第 `index1based` 项（1-based）；越界夹到边界、空表忽略 */
  function jumpTo1basedIndex(index1based: number) {
    const n = order.value.length;
    if (n === 0) return;
    currentIndex.value = Math.min(n - 1, Math.max(0, index1based - 1));
  }

  /**
   * 打开详情时按 0-based 快照下标定位；越界夹到边界，空表为 -1。
   * 替换同位的实体时直接传当前下标，不按新 id 重新查找。
   */
  function initBy0basedIndex(index0based: number, _fallbackId = "") {
    const n = order.value.length;
    currentIndex.value = n === 0 ? -1 : Math.min(n - 1, Math.max(0, index0based));
  }

  return {
    currentId,
    current,
    current1basedIndex,
    current0basedIndex,
    totalCount,
    nav,
    goFirst,
    goLast,
    jumpTo1basedIndex,
    initBy0basedIndex,
  };
}
