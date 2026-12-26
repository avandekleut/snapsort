import { z } from 'zod';
import { LIMITS } from './limits';

/** Ids are opaque strings made by the server (12 url-safe characters). */
export const idSchema = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z0-9_-]+$/);

const timestamp = z.string(); // ISO 8601

// ---- Identity ----

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(LIMITS.emailLength)
  .pipe(z.email());

export const userSchema = z.object({
  id: idSchema,
  /** The confirmed email address, if the person has confirmed one. */
  email: z.string().nullable(),
  createdAt: timestamp,
});
export type User = z.infer<typeof userSchema>;

export const requestLinkSchema = z.object({ email: emailSchema });
export type RequestLink = z.infer<typeof requestLinkSchema>;

export const verifyLinkSchema = z.object({
  token: z.string().min(20).max(200),
});

/** The one-time code from the sign-in email: 8 digits, typed with or without a space. */
export const verifyCodeSchema = z.object({
  code: z
    .string()
    .max(20)
    .transform((v) => v.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^\d{8}$/, 'The code is 8 digits')),
});
export type VerifyCode = z.infer<typeof verifyCodeSchema>;

// ---- Lists and items ----

export const listSettingsSchema = z.object({
  /** Show the progress sidebar while ranking. */
  sidebar: z.boolean(),
  /** Offer to swipe through new items first, throwing out the ones you don't want. */
  offerNarrowDown: z.boolean(),
});
export type ListSettings = z.infer<typeof listSettingsSchema>;

export const defaultListSettings: ListSettings = {
  sidebar: true,
  offerNarrowDown: false,
};

const label = z.string().trim().min(1).max(LIMITS.itemLabel);
/** Other facts about an item (a spreadsheet's other columns), in column order. */
const details = z
  .record(z.string().max(LIMITS.detailKey), z.string().max(LIMITS.detailValue))
  .refine(
    (d) => Object.keys(d).length <= LIMITS.detailsPerItem,
    `at most ${LIMITS.detailsPerItem} details`,
  )
  .refine(
    (d) => JSON.stringify(d).length <= LIMITS.itemDetails,
    'details are too long',
  );
const imageUrl = z
  .string()
  .max(LIMITS.imageUrl)
  .refine((u) => /^https?:\/\//i.test(u), 'must be an http(s) link');

export const itemInputSchema = z.object({
  label,
  /** Copies available, for allocation. A person ranks the item once. */
  copies: z.number().int().min(1).max(LIMITS.copiesPerItem).default(1),
  details: details.optional(),
  /** A link to an image on another site. Never fetched by the server. */
  image: imageUrl.optional(),
});
export type ItemInput = z.input<typeof itemInputSchema>;

export const itemPatchSchema = z.object({
  label: label.optional(),
  copies: z.number().int().min(1).max(LIMITS.copiesPerItem).optional(),
  /** null clears it. */
  details: details.nullable().optional(),
  image: imageUrl.nullable().optional(),
});

export const itemSchema = z.object({
  id: idSchema,
  label: z.string(),
  copies: z.number().int(),
  details: z.record(z.string(), z.string()).optional(),
  image: z.string().optional(),
  /** An uploaded image: files at /img/lists/<listId>/<imageKey>/{full,thumb}. */
  imageKey: z.string().optional(),
  thumbhash: z.string().optional(),
  /** Display order: ascending. */
  position: z.number(),
});
export type Item = z.infer<typeof itemSchema>;

export const listSchema = z.object({
  id: idSchema,
  ownerId: idSchema,
  name: z.string(),
  settings: listSettingsSchema,
  itemCount: z.number().int(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type List = z.infer<typeof listSchema>;

export const createListSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.listName),
  items: z.array(itemInputSchema).max(LIMITS.itemsPerRequest).default([]),
  settings: listSettingsSchema.partial().optional(),
});
export type CreateList = z.input<typeof createListSchema>;

export const updateListSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.listName).optional(),
  settings: listSettingsSchema.partial().optional(),
});

export const addItemsSchema = z.object({
  items: z.array(itemInputSchema).min(1).max(LIMITS.itemsPerRequest),
});

export const listWithItemsSchema = z.object({
  list: listSchema,
  items: z.array(itemSchema),
});
export type ListWithItems = z.infer<typeof listWithItemsSchema>;

// ---- A person's ranking state for one list ----

const ids = z.array(idSchema).max(LIMITS.itemsPerList);

export const sortStateSchema = z.object({
  sorted: ids,
  pending: ids,
  lo: z.number().int().min(0),
  hi: z.number().int().min(0),
  answered: z.number().int().min(0),
});

/** A "not interested" pass in progress. */
export const triageSchema = z.object({
  queue: ids,
  kept: ids,
  log: z
    .array(z.object({ id: idSchema, keep: z.boolean() }))
    .max(LIMITS.itemsPerList),
});

const itemIds = z.object({ ids });

/**
 * "Rank again" in progress: `ids` went back through the search. `before` is
 * what cancelling restores (the run's own undo steps stay in the browser).
 */
export const rankAgainRunSchema = z.object({
  ids,
  before: z.object({
    sort: sortStateSchema,
    milestones: z.array(z.number().int().min(0).max(100)).max(10),
    notInterested: ids,
    lastAgain: itemIds.nullable(),
  }),
});

export const rankingStateSchema = z.object({
  sort: sortStateSchema,
  /** Items thrown out in the pass: the shared bottom tier. */
  notInterested: ids,
  triage: triageSchema.nullable(),
  /** This person's choice; null follows the list's setting. */
  sidebar: z.boolean().nullable(),
  /** The screen before ranking: swipe first, or rank all. Null until chosen. */
  choice: z.enum(['narrow', 'all']).nullable().default(null),
  /** Progress milestones (percent) already announced. */
  milestones: z.array(z.number().int().min(0).max(100)).max(10).default([]),
  again: rankAgainRunSchema.nullable().default(null),
  /** Items a finished "rank again" run placed, for its one undo step. */
  lastAgain: itemIds.nullable().default(null),
});
export type RankingState = z.infer<typeof rankingStateSchema>;

export const rankingSchema = z.object({
  /** Starts at 0 (nothing saved yet) and goes up by one on each save. */
  version: z.number().int().min(0),
  state: rankingStateSchema.nullable(),
  /** Items of the list the saved state doesn't mention (added since). */
  unplacedItemIds: z.array(idSchema),
  updatedAt: timestamp.nullable(),
});
export type Ranking = z.infer<typeof rankingSchema>;

/** What the home page shows of one list: no items, no ranking state. */
export const listSummarySchema = z.object({
  id: idSchema,
  name: z.string(),
  itemCount: z.number().int().min(0),
  /** Items thrown out (counted in itemCount). */
  notInterestedCount: z.number().int().min(0),
  /** Items placed in the ranked order so far. */
  placedCount: z.number().int().min(0),
  /** Nothing left to do: no pass in progress and every item placed. */
  done: z.boolean(),
  /** A "narrow down" pass is unfinished (no progress bar then). */
  inPass: z.boolean(),
  /** 0..1 over the comparisons answered and still to come. */
  progress: z.number().min(0).max(1),
  /** Worst-case comparisons left. */
  questionsLeft: z.number().int().min(0),
  updatedAt: timestamp,
  /** When this person last saved a ranking; null if never. */
  rankedAt: timestamp.nullable(),
});
export type ListSummary = z.infer<typeof listSummarySchema>;

export const listSummariesSchema = z.object({
  lists: z.array(listSummarySchema),
});

export const saveRankingSchema = z.object({
  /** The version this edit was made from. 0 when nothing was saved yet. */
  expectedVersion: z.number().int().min(0),
  state: rankingStateSchema,
});
export type SaveRanking = z.infer<typeof saveRankingSchema>;

// ---- Images ----

export const presignedPostSchema = z.object({
  url: z.string(),
  fields: z.record(z.string(), z.string()),
});

export const uploadTicketSchema = z.object({
  uploadId: idSchema,
  full: presignedPostSchema,
  thumb: presignedPostSchema,
  maxBytes: z.number().int(),
  expiresInSeconds: z.number().int(),
});
export type UploadTicket = z.infer<typeof uploadTicketSchema>;

export const attachImageSchema = z.object({
  uploadId: idSchema,
  thumbhash: z.string().max(LIMITS.thumbhash).optional(),
});

// ---- Errors ----

export const errorCodes = [
  'bad_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'version_conflict',
  'limit_reached',
  'rate_limited',
  'invalid_state',
  'upload_missing',
  'upload_invalid',
  'invalid_link',
  'wrong_browser',
] as const;
export type ErrorCode = (typeof errorCodes)[number];

export const errorSchema = z.object({
  error: z.object({ code: z.enum(errorCodes), message: z.string() }),
});
export type ApiError = z.infer<typeof errorSchema>;
