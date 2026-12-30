import type { Details } from 'shared';
import type { NewItem } from './lists';

/**
 * The key-value rows the detail view shows for an item: its `details` in
 * order (blank values left out), then "Copies" when there is more than one.
 */
export function detailRows(item: NewItem): [string, string][] {
  const rows = (item.details ?? [])
    .map(([k, v]): [string, string] => [k.trim(), v.trim()])
    .filter(([k, v]) => k !== '' && v !== '');
  if (item.copies !== undefined && item.copies > 1)
    rows.push(['Copies', String(item.copies)]);
  return rows;
}

/** The values alone, on one line, for under an item's name. */
export const detailsSummary = (details: Details | undefined): string =>
  (details ?? [])
    .map(([, v]) => v.trim())
    .filter(Boolean)
    .join(' · ');
