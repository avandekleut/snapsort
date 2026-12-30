/** The one-time "hold a row to move it" hint: shown until the first move or a dismissal. */
const HINT_KEY = 'snapsort:drag-hint-done';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function hintDone(store: Store | undefined = safeStore()): boolean {
  try {
    return store?.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
}

/** Called on the first successful move, or when the hint is dismissed. */
export function markHintDone(store: Store | undefined = safeStore()): void {
  try {
    store?.setItem(HINT_KEY, '1');
  } catch {
    // Private mode: the hint just shows again next visit.
  }
}

export function hintText(touch: boolean, opens = true): string {
  if (!opens)
    return touch ? 'Hold and drag a row to reorder' : 'Drag a row to reorder';
  return touch
    ? 'Tap an item for options, hold and drag to reorder'
    : 'Click an item for options, drag to reorder';
}

function safeStore(): Store | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}
