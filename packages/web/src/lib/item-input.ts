import { detailsSize, LIMITS, type Details, type ItemInput } from 'shared';

interface Entered {
  label: string;
  image?: string | undefined;
  copies?: number | undefined;
  details?: Details | undefined;
}

/**
 * What the server will accept for an item typed or imported by a person:
 * labels and details cut to the limits, only http(s) image links (a pasted
 * data: URL is dropped), copies a whole number from 1.
 */
export function toItemInput(item: Entered): ItemInput {
  const label = item.label.trim().slice(0, LIMITS.itemLabel) || '?';
  const input: ItemInput = { label };
  if (item.copies !== undefined)
    input.copies = Math.min(
      LIMITS.copiesPerItem,
      Math.max(1, Math.round(item.copies) || 1),
    );
  if (
    item.image &&
    item.image.length <= LIMITS.imageUrl &&
    /^https?:\/\//i.test(item.image)
  )
    input.image = item.image;
  const details = cutDetails(item.details);
  if (details) input.details = details;
  return input;
}

function cutDetails(details: Details | undefined): Details | undefined {
  if (!details) return undefined;
  const out: Details = [];
  for (const [k, v] of details.slice(0, LIMITS.detailsPerItem)) {
    const pair: [string, string] = [
      k.slice(0, LIMITS.detailKey),
      v.slice(0, LIMITS.detailValue),
    ];
    if (detailsSize([...out, pair]) > LIMITS.itemDetails) break;
    out.push(pair);
  }
  return out.length ? out : undefined;
}
