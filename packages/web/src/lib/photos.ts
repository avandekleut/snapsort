/**
 * A photo added without a name is called "Item N". That is its real label, so
 * emails, toasts and exports need nothing special; the Items tab offers a
 * field to name it for as long as the label still has that shape.
 */
const DEFAULT_LABEL = /^Item (\d{1,6})$/;

/**
 * Labels for `count` new photos, numbered after what is on the list: past both
 * the number of items and any "Item N" already there, so none repeats.
 */
export function defaultLabels(
  count: number,
  existing: readonly string[],
): string[] {
  const last = existing.reduce(
    (most, label) =>
      Math.max(most, Number(DEFAULT_LABEL.exec(label)?.[1] ?? 0)),
    existing.length,
  );
  return Array.from({ length: count }, (_, i) => `Item ${last + 1 + i}`);
}

/** A picture still waiting for a name of its own. */
export const isUnnamed = (item: {
  label: string;
  image?: string | undefined;
  photo?: object | undefined;
}): boolean =>
  DEFAULT_LABEL.test(item.label) && Boolean(item.photo || item.image);
