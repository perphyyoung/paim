/**
 * 笔记编辑历史：撤销 / 重做各保留固定步数，输入连续合并，结构操作单步。
 */
export interface NoteHistoryCaret {
  field: "title" | "content" | null;
  start: number;
  end: number;
}

export interface NoteHistorySnapshot {
  title: string;
  content: string;
  caret: NoteHistoryCaret;
}

export interface RecordOptions {
  /** 同一 key 且间隔小于 COALESCE_MS 的输入合并为一步；结构操作传 null。 */
  coalesceKey?: string | null;
}

const COALESCE_MS = 600;

function clone(snapshot: NoteHistorySnapshot): NoteHistorySnapshot {
  return {
    title: snapshot.title,
    content: snapshot.content,
    caret: { ...snapshot.caret },
  };
}

function sameDocument(a: NoteHistorySnapshot, b: NoteHistorySnapshot): boolean {
  return a.title === b.title && a.content === b.content;
}

export function useNoteHistory(limit = 10) {
  const maxSteps = Math.max(1, Math.floor(limit));
  let past: NoteHistorySnapshot[] = [];
  let future: NoteHistorySnapshot[] = [];
  let present: NoteHistorySnapshot | null = null;
  let lastKey: string | null = null;
  let lastAt = 0;

  function reset(snapshot: NoteHistorySnapshot): void {
    past = [];
    future = [];
    present = clone(snapshot);
    lastKey = null;
    lastAt = 0;
  }

  function replacePresent(snapshot: NoteHistorySnapshot): void {
    if (!present) {
      reset(snapshot);
      return;
    }
    present = clone(snapshot);
  }

  function record(next: NoteHistorySnapshot, options: RecordOptions = {}): void {
    const incoming = clone(next);
    if (!present) {
      present = incoming;
      return;
    }
    if (sameDocument(present, incoming)) {
      present = incoming;
      return;
    }

    const key = options.coalesceKey ?? null;
    const now = Date.now();
    const canCoalesce =
      key !== null && key === lastKey && now - lastAt < COALESCE_MS && future.length === 0;

    if (!canCoalesce) {
      past.push(present);
      if (past.length > maxSteps) past.shift();
    }
    present = incoming;
    future = [];
    lastKey = key;
    lastAt = now;
  }

  function undo(): NoteHistorySnapshot | null {
    const previous = past.pop();
    if (!previous || !present) return null;
    future.push(present);
    if (future.length > maxSteps) future.shift();
    present = previous;
    lastKey = null;
    lastAt = 0;
    return clone(present);
  }

  function redo(): NoteHistorySnapshot | null {
    const next = future.pop();
    if (!next || !present) return null;
    past.push(present);
    if (past.length > maxSteps) past.shift();
    present = next;
    lastKey = null;
    lastAt = 0;
    return clone(present);
  }

  return {
    reset,
    replacePresent,
    record,
    undo,
    redo,
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    undoDepth: () => past.length,
    redoDepth: () => future.length,
  };
}
