/**
 * 嵌套详情「栈」：详情弹窗里再开详情时的那两层槽位（嵌套图像 / 嵌套提示词，各至多一个）。
 *
 * 模型与规则见 docs/开发经验.md 第 5 节：
 * - 第 0 层是页面级的原始详情，**永不被替换**；
 * - 嵌套的图像 / 提示词各只保留一个槽：同类结果换那一类的槽，跨类结果用另一类槽；
 * - 槽内容换代即换实例（渲染层 `:key` 跟内容 id 走），所以详情快照（useDetailSnapshot）永远对得上内容。
 *
 * 为什么独立成「栈」：早先两个详情弹窗各持一个跨类槽，规则散在四处（`isNested` 分支、emit 上抛、
 * `:key` 重建、若干 per-instance 回调），每加一条路径都要在两层各接一次线 —— 漏接就是静默失效
 * 或「越点越多」。现在：页面 provide 一份实例并渲染 `<NestedDetailSlots>`，详情弹窗只调
 * `openNested(kind, id)`，并订阅 `revision` / `safeSynced` 做自己的数据同步。
 */
import { computed, inject, provide, ref, type ComputedRef, type InjectionKey, type Ref } from "vue";
import { commands, type Image, type ImageCard, type PromptCard } from "@/bindings";
import type { ToastType } from "@/components/useToast";
import { overlayStackZ } from "@/utils/modalZ";

export type NestedKind = "image" | "prompt";

/** 相似结果页的查询源快照（由发起详情在打开那一刻给出，与结果页组件解耦） */
export interface SimilarQuery {
  /** 查询源类型（与后端 `MixedSource` 同名值） */
  sourceKind: "Image" | "Prompt";
  /** 查询源 id */
  sourceId: string;
  /** 源是否已有向量（`vec IS NOT NULL`）：无向量时入口不可点，也不打开结果页 */
  hasVec: boolean;
  /** 源文案：图像优先给「关联提示词内容」，没有才给文件名；提示词给内容 */
  sourceName?: string;
  /** 源文案类型：`content` 按内容渲染（多行、最多 3 行），`name` 单行截断 */
  sourceTextKind?: "name" | "content";
}

/** 嵌套图像槽（`thumbs` 恒空 —— 详情自己按 id 解析原图，缩略图只在解析期间作兜底） */
export interface NestedImageSlot {
  /** 当前卡（单卡路径用；集合路径取 cards[initialIndex]，兼容既有读取） */
  card: ImageCard;
  cards: ImageCard[];
  order: string[];
  initialIndex: number;
  token: number;
  thumbs: Record<string, string>;
}

/** 嵌套提示词槽（标签由详情自身缓存读取） */
export interface NestedPromptSlot {
  cards: PromptCard[];
  order: string[];
  initialIndex: number;
  token: number;
}

export interface NestedDetails {
  image: Ref<NestedImageSlot | null>;
  prompt: Ref<NestedPromptSlot | null>;
  /** 槽的遮罩层级：由「覆盖层 z 栈」按打开顺序给出（见 createNestedDetails 里的 zStack） */
  imageZ: ComputedRef<number>;
  promptZ: ComputedRef<number>;
  /** 是否存在高于 z 的覆盖层：详情据此放行 Ctrl+F、停用导航胶囊。主页详情 z=50 恒有上层，栈顶嵌套槽无上层 */
  hasLayerAbove(z: number): boolean;
  /** 槽内容变化的计数（编辑 / 换图 / 安全联动）：宿主详情据此重拉自己的关联数据 */
  revision: Ref<number>;
  /** 最近一次来自嵌套详情的「安全评级联动」，底层据此同步自己那条（写库已由命令完成） */
  safeSynced: Ref<{ at: number; isSafe: boolean } | null>;
  /**
   * 打开或替换某一类槽（同类槽天然只有一个 → 「替换」就是覆盖）。
   * `snapshotIds` 给出「进入时的查看顺序」（可含重复 id，如笔记正文的多次引用）；
   * 不传时为单卡路径（主页卡片 / 相似结果 / 二级跳转），行为与旧版一致。
   */
  openNested(kind: NestedKind, id: string, snapshotIds?: string[]): Promise<void>;
  /** 嵌套图像详情里换了图：按 oldId 原位换掉槽内容，重复 id 快照里只换被替换的那一项 */
  replaceNestedImage(img: Image, oldId?: string): void;
  closeNested(kind: NestedKind): void;
  /** 关闭全部槽：原始详情关闭 / 换条时调用，避免槽悬在页面上没有宿主 */
  closeAll(): void;
  /** 槽内部报告「内容变了」（由 `<NestedDetailSlots>` 转发） */
  reportChanged(): void;
  /** 槽内部报告「安全评级联动」（由 `<NestedDetailSlots>` 转发） */
  reportSafeSynced(isSafe: boolean): void;

  // —— 相似结果页：全局单例（只保留最新打开的一个），页面级渲染 ——
  /** 当前结果页的查询源；null = 未打开 */
  similar: Ref<SimilarQuery | null>;
  /** 结果页遮罩层级（z 栈内位置） */
  similarZ: ComputedRef<number>;
  /** 结果页是否为当前最上层（上面叠着它点开的详情时为 false → 不抢 Esc） */
  similarIsTop: ComputedRef<boolean>;
  /** 打开 / 换源（结果页是单例：再次调用即就地换源并抬到最上） */
  openSimilar(query: SimilarQuery): void;
  /** 显式关闭结果页 */
  closeSimilar(): void;
}

const KEY: InjectionKey<NestedDetails> = Symbol("nested-details");

/// 嵌套详情槽在 z 栈里的固定 token（每类只有一个槽）
const Z_NESTED_IMAGE = "nested:image";
const Z_NESTED_PROMPT = "nested:prompt";
/// 相似结果页在 z 栈里的固定 token（单例，同时只有一个）
const Z_SIMILAR = "similar";

/** 建一份栈实例（页面 provide + 渲染槽位组件；测试与页面各持一份，互不串味） */
export function createNestedDetails(
  showToast: (message: string, type?: ToastType) => void,
): NestedDetails {
  const image = ref<NestedImageSlot | null>(null);
  const prompt = ref<NestedPromptSlot | null>(null);
  /// 快照换代令牌：每次给一类槽装入新快照即 +1；快照内翻页不动（渲染层 :key 只认它）
  let snapshotToken = 0;
  const revision = ref(0);
  const safeSynced = ref<{ at: number; isSafe: boolean } | null>(null);

  /// 覆盖层 z 栈：第 0 层详情固定 ModalZ.baseModal（基准，不入栈），其余覆盖层（嵌套详情槽、相似结果页）
  /// 按**打开顺序**入栈编号，z = overlayStackZ(栈内位置)。这样「结果页 → 点结果开的详情」天然在上
  /// （后者入栈更晚），且某层关闭后其余重新紧凑编号 —— 层数有界，不会把 z 顶到
  /// InlineDialog(inlineDialog) / 右键菜单(contextMenu) 之上。栈本身只在内部用，对外只暴露各层的 z。
  const zStack = ref<string[]>([]);
  const imageZ = computed(() => overlayStackZ(zStack.value.indexOf(Z_NESTED_IMAGE)));
  const promptZ = computed(() => overlayStackZ(zStack.value.indexOf(Z_NESTED_PROMPT)));

  /** 入栈（按打开顺序编号）；token 已在栈里则「抬到最上」 */
  function pushZ(token: string): void {
    zStack.value = [...zStack.value.filter((t) => t !== token), token];
  }
  /** 出栈（关闭时调用） */
  function dropZ(token: string): void {
    zStack.value = zStack.value.filter((t) => t !== token);
  }

  /** 我这一层之上是否还有覆盖层：主页详情传 baseModal，槽传自己的 z（栈顶即无上层） */
  function hasLayerAbove(z: number): boolean {
    return zStack.value.some((_, i) => overlayStackZ(i) > z);
  }

  /// 相似结果页：全局单例（只保留最新打开的一个）。页面级渲染，不挂在任何详情弹窗内部 ——
  /// 否则从嵌套详情点「同类结果」会替换该详情所在的槽 → 宿主重建 → 结果页被连带销毁。
  const similar = ref<SimilarQuery | null>(null);
  const similarZ = computed(() => overlayStackZ(zStack.value.indexOf(Z_SIMILAR)));
  const similarIsTop = computed(() => zStack.value[zStack.value.length - 1] === Z_SIMILAR);
  function openSimilar(query: SimilarQuery): void {
    // 检索入口按源是否已有向量门控：无向量时现场算 embedding 的旧路径不再走这里
    if (!query.hasVec) {
      showToast("未建立向量，请在设置页增量索引后检索", "warning");
      return;
    }
    similar.value = query;
    // 入栈 / 抬到最上：结果页永远在该时刻的「发起详情」之上；点结果开出的详情再叠在它之上
    pushZ(Z_SIMILAR);
  }
  function closeSimilar(): void {
    similar.value = null;
    dropZ(Z_SIMILAR);
  }

  function reportChanged(): void {
    revision.value += 1;
  }

  /**
   * 按传入 id 顺序重建卡片数组：批量命令按 ids 逐个查（重复 id 返回重复卡），
   * 软删项会缺卡——用映射回填并按 order 重建，保证 cards 与 order 下标一一对应。
   */
  function alignByIds<T extends { id: string }>(cards: T[], order: string[]): T[] {
    const map = new Map(cards.map((card) => [card.id, card]));
    return order.map((id) => map.get(id)).filter((card): card is T => !!card);
  }

  async function openNested(kind: NestedKind, id: string, snapshotIds?: string[]): Promise<void> {
    if (!id) return;
    const token = ++snapshotToken;
    // 目标已经在这一类槽里且无快照：**只抬到最上**（不重复拉取，避免白换 props）。
    // 这是三级链路第三跳的常见情形（图像→提示词→图像，第三跳的目标往往就是上面那层已展示的那条）
    if (!snapshotIds) {
      if (kind === "image" && image.value?.card.id === id) {
        pushZ(Z_NESTED_IMAGE);
        return;
      }
      if (kind === "prompt" && prompt.value?.cards[0]?.id === id) {
        pushZ(Z_NESTED_PROMPT);
        return;
      }
    }
    if (kind === "image") {
      try {
        let cards: ImageCard[];
        let order: string[];
        if (snapshotIds?.length) {
          cards = alignByIds(await commands.imageCardsByIds(snapshotIds), snapshotIds);
          order = cards.map((card) => card.id);
        } else {
          const detail = await commands.getImageDetail(id);
          cards = [detail];
          order = [id];
        }
        const initialIndex = Math.max(0, order.indexOf(id));
        image.value = {
          card: cards[initialIndex] ?? cards[0],
          cards,
          order,
          initialIndex,
          token,
          thumbs: {},
        };
        pushZ(Z_NESTED_IMAGE);
      } catch {
        showToast("打开图像详情失败", "error");
      }
      return;
    }
    try {
      let cards: PromptCard[];
      let order: string[];
      if (snapshotIds?.length) {
        cards = alignByIds(await commands.promptCardsByIds(snapshotIds), snapshotIds);
        order = cards.map((card) => card.id);
      } else {
        const [card] = await commands.promptCardsByIds([id]);
        if (!card) {
          showToast("提示词不存在或已在回收站", "warning");
          return;
        }
        cards = [card];
        order = [id];
      }
      const initialIndex = Math.max(0, order.indexOf(id));
      prompt.value = { cards, order, initialIndex, token };
      pushZ(Z_NESTED_PROMPT);
    } catch {
      showToast("打开提示词详情失败", "error");
    }
  }

  function replaceNestedImage(img: Image, oldId?: string): void {
    const slot = image.value;
    if (!slot) return;
    // 原位替换：按 oldId 找到当前那一项（重复 id 快照里只换被替换的 occurrence）。
    // 找不到时回退到 initialIndex —— 与详情替换后立即 initBy0basedIndex 的下标一致。
    const target = oldId ? slot.order.indexOf(oldId) : -1;
    const index =
      target >= 0 ? target : Math.min(slot.initialIndex, Math.max(0, slot.cards.length - 1));
    const cards = slot.cards.map((card, i) => (i === index ? img : card));
    image.value = {
      ...slot,
      card: cards[index] ?? img,
      cards,
      order: slot.order.map((id, i) => (i === index ? img.id : id)),
    };
    pushZ(Z_NESTED_IMAGE);
    reportChanged();
  }

  function closeNested(kind: NestedKind): void {
    if (kind === "image") {
      image.value = null;
      dropZ(Z_NESTED_IMAGE);
    } else {
      prompt.value = null;
      dropZ(Z_NESTED_PROMPT);
    }
  }

  function closeAll(): void {
    image.value = null;
    prompt.value = null;
    similar.value = null;
    dropZ(Z_NESTED_IMAGE);
    dropZ(Z_NESTED_PROMPT);
    dropZ(Z_SIMILAR);
  }

  return {
    image,
    prompt,
    imageZ,
    promptZ,
    hasLayerAbove,
    revision,
    safeSynced,
    openNested,
    replaceNestedImage,
    closeNested,
    closeAll,
    reportChanged,
    reportSafeSynced: (isSafe: boolean) => {
      safeSynced.value = { at: revision.value + 1, isSafe };
    },
    similar,
    similarZ,
    similarIsTop,
    openSimilar,
    closeSimilar,
  };
}

/** 页面侧：建实例并 provide，同时返回给模板渲染槽位组件用 */
export function provideNestedDetails(
  showToast: (message: string, type?: ToastType) => void,
): NestedDetails {
  const nested = createNestedDetails(showToast);
  provide(KEY, nested);
  return nested;
}

/** 详情弹窗侧：取页面注入的栈（页面没 provide 时直接报错，避免静默无反应） */
export function useNestedDetails(): NestedDetails {
  const nested = inject(KEY);
  if (!nested) throw new Error("useNestedDetails 需要页面 provideNestedDetails 后再用");
  return nested;
}
