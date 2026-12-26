export type MoveTo = { ok: true; index: number } | { ok: false; error: string };

/**
 * Read a "move to #" entry for a list of `count` ranked items. `index` is the
 * zero-based target position.
 */
export function parseMoveTo(text: string, count: number): MoveTo {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed))
    return { ok: false, error: 'Enter a rank number' };
  const n = Number(trimmed);
  if (n < 1 || n > count)
    return { ok: false, error: `Pick a number from 1 to ${count}` };
  return { ok: true, index: n - 1 };
}
