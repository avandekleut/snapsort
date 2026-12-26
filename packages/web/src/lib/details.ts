import type { NewItem } from './lists';

/**
 * The key-value rows the detail view shows for an item: its `details` in
 * order (blank values left out), then "Copies" when there is more than one.
 */
export function detailRows(item: NewItem): [string, string][] {
  const rows = Object.entries(item.details ?? {})
    .map(([k, v]): [string, string] => [k.trim(), String(v).trim()])
    .filter(([k, v]) => k !== '' && v !== '');
  if (item.copies !== undefined && item.copies > 1)
    rows.push(['Copies', String(item.copies)]);
  return rows;
}
