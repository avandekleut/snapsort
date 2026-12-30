import { useState } from 'react';

/** How big the Items tab's rows are: 40px pictures, or 96px. */
export type RowSize = 'compact' | 'large';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The choice is per list: what suits a list of photos doesn't suit a list of words. */
const key = (listId: string) => `snapsort:row-size:${listId}`;

/** Large when most items have a picture. */
export function defaultRowSize(
  items: readonly { photo?: object | undefined; image?: string | undefined }[],
): RowSize {
  const pictured = items.filter((i) => i.photo || i.image).length;
  return pictured * 2 > items.length ? 'large' : 'compact';
}

/** What this device chose for this list, if anything. */
export function loadRowSize(
  listId: string,
  store: Store | undefined = safeStore(),
): RowSize | null {
  try {
    const saved = store?.getItem(key(listId));
    return saved === 'compact' || saved === 'large' ? saved : null;
  } catch {
    return null;
  }
}

export function saveRowSize(
  listId: string,
  size: RowSize,
  store: Store | undefined = safeStore(),
): void {
  try {
    store?.setItem(key(listId), size);
  } catch {
    // Private mode: the choice lasts until the page is left.
  }
}

function safeStore(): Store | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

/**
 * The saved choice, else the default. The default is worked out when the list
 * is opened and again when items are added, not when an item gets a picture,
 * so rows never change size under the finger that is adding one.
 */
export function useRowSize(
  listId: string,
  items: Parameters<typeof defaultRowSize>[0],
): [RowSize, (size: RowSize) => void] {
  const [chosen, setChosen] = useState(() => loadRowSize(listId));
  const [auto, setAuto] = useState(() => ({
    count: items.length,
    size: defaultRowSize(items),
  }));
  if (items.length !== auto.count)
    setAuto({
      count: items.length,
      size: items.length > auto.count ? defaultRowSize(items) : auto.size,
    });
  return [
    chosen ?? auto.size,
    (size) => {
      saveRowSize(listId, size);
      setChosen(size);
    },
  ];
}
