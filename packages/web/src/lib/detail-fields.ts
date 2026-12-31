import { detailsSize, LIMITS, uniqueDetails, type Details } from 'shared';

/** One row of the item editor's details, as typed. */
export interface Field {
  key: string;
  value: string;
}

export const isBlankField = (f: Field) => !f.key.trim() && !f.value.trim();

/**
 * What the typed rows save as: trimmed, cut to the limits, rows missing a name
 * or a value dropped, one per name. Null when nothing is left.
 */
export function fieldsToDetails(fields: readonly Field[]): Details | null {
  const pairs = fields
    .map((f): [string, string] => [
      f.key.trim().slice(0, LIMITS.detailKey),
      f.value.trim().slice(0, LIMITS.detailValue),
    ])
    .filter(([k, v]) => k && v);
  const out = uniqueDetails(pairs).slice(0, LIMITS.detailsPerItem);
  return out.length ? out : null;
}

export const detailsTooLong = (details: Details | null) =>
  !!details && detailsSize(details) > LIMITS.itemDetails;

/**
 * Text pasted into a name field, as rows: "Name: value" or tab-separated (two
 * spreadsheet columns), one a line. Null when it is just a name, to paste as
 * usual.
 */
export function pastedFields(text: string): Field[] | null {
  if (!/[\r\n\t]|: /.test(text.trim())) return null;
  const fields = text
    .split(/[\r\n]+/)
    .filter((line) => line.trim())
    .map((line) => {
      // A link's "https://" is not the separator.
      const at = line.search(/\t|:(?!\/\/)/);
      return at < 0
        ? { key: line.trim(), value: '' }
        : { key: line.slice(0, at).trim(), value: line.slice(at + 1).trim() };
    });
  return fields.length ? fields : null;
}

/** The names other items use, in the order first seen. */
export function usedKeys(
  items: readonly { id: string; details?: Details }[],
  except: string,
): string[] {
  return [
    ...new Set(
      items
        .filter((i) => i.id !== except)
        .flatMap((i) => (i.details ?? []).map(([k]) => k.trim()))
        .filter(Boolean),
    ),
  ];
}

/** Names to offer for a row: matching what is typed and not already a row. */
export function suggestKeys(
  known: readonly string[],
  fields: readonly Field[],
  row: number,
): string[] {
  const lower = (s: string) => s.trim().toLowerCase();
  const typed = lower(fields[row]?.key ?? '');
  const taken = new Set(
    fields.filter((_, i) => i !== row).map((f) => lower(f.key)),
  );
  // Typed exactly: nothing left to suggest.
  if (known.some((k) => k === fields[row]?.key.trim())) return [];
  return known
    .filter((k) => !taken.has(lower(k)) && lower(k).includes(typed))
    .slice(0, 6);
}
