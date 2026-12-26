/** Limits the API enforces. The web app can read them to validate early. */
export const LIMITS = {
  listsPerUser: 100,
  itemsPerList: 2000,
  /** Items accepted in one request (spreadsheet imports go in batches). */
  itemsPerRequest: 500,
  listName: 120,
  itemLabel: 200,
  itemDetails: 2000,
  detailsPerItem: 30,
  detailKey: 100,
  detailValue: 500,
  imageUrl: 2000,
  copiesPerItem: 1000,
  /** Each of the two uploaded files (full and thumb), in bytes. */
  imageBytes: 2 * 1024 * 1024,
  thumbhash: 64,
  emailLength: 254,
  /** Magic link requests per hour, per user and per email address. */
  linkRequestsPerHour: 5,
  /** Minutes a magic link works for. */
  linkMinutes: 15,
  /** Wrong codes allowed on one magic link before it is locked. */
  linkCodeAttempts: 5,
} as const;

export const IMAGE_CONTENT_TYPE = 'image/webp';
