import { LIMITS, type ItemInput } from 'shared';

interface Entered {
  label: string;
  image?: string | undefined;
  copies?: number | undefined;
  details?: Record<string, string> | undefined;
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

function cutDetails(
  details: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!details) return undefined;
  const out: Record<string, string> = {};
  let size = 2; // the braces
  for (const [k, v] of Object.entries(details)) {
    const key = k.slice(0, LIMITS.detailKey);
    const value = String(v).slice(0, LIMITS.detailValue);
    const cost = JSON.stringify({ [key]: value }).length;
    if (
      Object.keys(out).length >= LIMITS.detailsPerItem ||
      size + cost > LIMITS.itemDetails
    )
      break;
    out[key] = value;
    size += cost;
  }
  return Object.keys(out).length ? out : undefined;
}
