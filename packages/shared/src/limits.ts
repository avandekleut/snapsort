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
  /** Members of one list. */
  membersPerList: 500,
  memberName: 40,
  /** Email invites an owner may send per day. */
  emailInvitesPerDay: 50,
  emailInvitesPerRequest: 100,
  /** Draft runs per list per hour. */
  draftRunsPerHour: 20,
  /** Lock, unlock and hand-out changes per list per hour. */
  draftEditsPerHour: 300,
  /** Most locks one run holds. */
  draftLocks: 2000,
  /** Stored size of one run (result plus the rankings it used), in characters of JSON. */
  draftBytes: 5_000_000,
  /** Unknown invite codes one address may try in a window, then 429. */
  joinMisses: 30,
  joinMissSeconds: 600,
  /** New guest users one IP address (IPv6: /64) may get in an hour. */
  guestsPerIpHour: 60,
  /** Magic link requests per hour, per user and per email address. */
  linkRequestsPerHour: 5,
  /** Minutes a magic link works for. */
  linkMinutes: 15,
  /** Wrong codes allowed on one magic link before it is locked. */
  linkCodeAttempts: 5,
} as const;

/**
 * What an uploaded picture may be. WebP where the browser can encode it; JPEG
 * where it can't (Safari, on iPhone and Mac).
 */
export const IMAGE_CONTENT_TYPES = ['image/webp', 'image/jpeg'] as const;
export type ImageContentType = (typeof IMAGE_CONTENT_TYPES)[number];
