import { describe, expect, it } from "vitest";
import { ref } from "vue";
import { useDetailSnapshot } from "./useDetailSnapshot";

interface Card {
  id: string;
}

describe("useDetailSnapshot（重复 id 快照）", () => {
  it("nav 按位置推进，重复 id 之间不卡在首次出现处", () => {
    const snap = useDetailSnapshot<Card>(
      () => [{ id: "a" }, { id: "b" }, { id: "a" }],
      ref(["a", "b", "a"]),
    );
    snap.initBy0basedIndex(0);
    expect(snap.currentId.value).toBe("a");
    expect(snap.current1basedIndex.value).toBe(1);

    snap.nav(1);
    expect(snap.currentId.value).toBe("b");
    expect(snap.current1basedIndex.value).toBe(2);

    snap.nav(1);
    expect(snap.currentId.value).toBe("a");
    expect(snap.current1basedIndex.value).toBe(3);

    snap.nav(1);
    expect(snap.current1basedIndex.value).toBe(3);
    snap.nav(-1);
    expect(snap.current1basedIndex.value).toBe(2);
  });

  it("jump / goFirst / goLast 用 1-based 序号在重复 id 上定位", () => {
    const snap = useDetailSnapshot<Card>(() => [], ref(["a", "b", "a"]));
    snap.jumpTo1basedIndex(3);
    expect(snap.current0basedIndex.value).toBe(2);
    expect(snap.currentId.value).toBe("a");
    snap.goFirst();
    expect(snap.current0basedIndex.value).toBe(0);
    snap.goLast();
    expect(snap.current0basedIndex.value).toBe(2);
  });

  it("replace 同位置后 init 保持下标，不按新 id 重查", () => {
    const cards = ref<Card[]>([{ id: "a" }, { id: "b" }, { id: "a" }]);
    const order = ref(["a", "b", "a"]);
    const snap = useDetailSnapshot<Card>(() => cards.value, order);
    snap.initBy0basedIndex(2);
    // 替换当前 occurrence：cards 与 order 同位置换入新 id（replaceNestedImage 的行为）
    cards.value = [{ id: "a" }, { id: "b" }, { id: "c" }];
    order.value = ["a", "b", "c"];
    snap.initBy0basedIndex(snap.current0basedIndex.value);
    expect(snap.currentId.value).toBe("c");
    expect(snap.current1basedIndex.value).toBe(3);
  });
});
