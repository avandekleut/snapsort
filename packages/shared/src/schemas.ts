import { z } from 'zod';
import { LIMITS, IMAGE_CONTENT_TYPES } from './limits';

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
  /** A name the person gave, shown to people they invite. */
  name: z.string().nullable().default(null),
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

/** Who may join through an invite: anyone with the link, or only people with a confirmed email. */
export const joinModeSchema = z.enum(['anyone', 'email']);
export type JoinMode = z.infer<typeof joinModeSchema>;

/** The owner's choice for the narrow-down pass: Auto follows the size of the list. */
export const narrowDownSchema = z.enum(['auto', 'on', 'off']);
export type NarrowDown = z.infer<typeof narrowDownSchema>;

/** How a draft hands items out (see "The Results tab" in DESIGN.md). */
export const draftSettingsSchema = z.object({
  /** One item each, up to `max` each, or until the items run out. */
  items: z.enum(['one', 'upTo', 'all']),
  /** The N of "up to N". */
  max: z.number().int().min(2).max(100),
  /** Items someone threw out: never given, or only when nothing wanted is left. */
  unwanted: z.enum(['never', 'lastResort']),
  sameItemTwice: z.boolean(),
  /** Count rankings that aren't finished (unplaced items are unwanted). */
  includeUnfinished: z.boolean(),
});
export type DraftSettings = z.infer<typeof draftSettingsSchema>;

export const defaultDraftSettings: DraftSettings = {
  items: 'one',
  max: 3,
  unwanted: 'never',
  sameItemTwice: false,
  includeUnfinished: false,
};

/** What the Results tab decides: hand items out, pick one winner, or pick a shortlist. */
export const resultsModeSchema = z.enum(['draft', 'pickOne', 'topN']);
export type ResultsMode = z.infer<typeof resultsModeSchema>;

export const listSettingsSchema = z.object({
  /** Show the progress sidebar while ranking. */
  sidebar: z.boolean(),
  /** Offer to swipe through new items first, throwing out the ones you don't want. */
  offerNarrowDown: z.boolean(),
  /** Auto: on above 20 items when ranking starts. On and Off are kept as chosen. */
  narrowDown: narrowDownSchema,
  /** Who may join through an invite link or email invite. */
  joinMode: joinModeSchema,
  /** The owner ranks too ("I'm ranking too"). Off: the owner's ranking isn't counted or shown. */
  ownerRanks: z.boolean(),
  /** People may skip the comparisons and order the items themselves, by dragging. */
  dragToOrder: z.boolean(),
  /** The Results tab's mode. Pick one and Pick top N share one group ranking. */
  mode: resultsModeSchema,
  /** The N of Pick top N. */
  topN: z.number().int().min(1).max(100),
  /** The Results tab's draft settings (`includeUnfinished` also serves the voting modes). */
  draft: draftSettingsSchema,
  /** Results are private to the owner until shared; off hides them again. */
  resultsShared: z.boolean(),
  /** When shared: everyone sees everyone's results (off: only their own). */
  showEveryone: z.boolean(),
});
export type ListSettings = z.infer<typeof listSettingsSchema>;

export const defaultListSettings: ListSettings = {
  sidebar: true,
  offerNarrowDown: false,
  narrowDown: 'auto',
  joinMode: 'anyone',
  ownerRanks: true,
  dragToOrder: true,
  mode: 'draft',
  topN: 3,
  draft: defaultDraftSettings,
  resultsShared: false,
  showEveryone: true,
};

const label = z.string().trim().min(1).max(LIMITS.itemLabel);
/**
 * Other facts about an item (a spreadsheet's other columns) as [key, value]
 * pairs: the order given is the order shown. A list, not a map, because
 * DynamoDB doesn't keep a map's order.
 */
export type Details = [string, string][];

/**
 * Pairs from either form: a list of pairs, or the key→value map that older
 * rows and pages hold (in whatever order it comes). One pair per key: the last
 * value wins, at the first one's place.
 */
export function toDetails(details: Details | Record<string, string>): Details {
  return [
    ...new Map(Array.isArray(details) ? details : Object.entries(details)),
  ];
}

/** How much of an item's size limit its details take. */
export const detailsSize = (details: Details): number =>
  JSON.stringify(Object.fromEntries(details)).length;

const detailKey = z.string().max(LIMITS.detailKey);
const detailValue = z.string().max(LIMITS.detailValue);
const details = z
  .union([
    z.array(z.tuple([detailKey, detailValue])),
    z.record(detailKey, detailValue),
  ])
  .transform(toDetails)
  .refine(
    (d) => d.length <= LIMITS.detailsPerItem,
    `at most ${LIMITS.detailsPerItem} details`,
  )
  .refine((d) => detailsSize(d) <= LIMITS.itemDetails, 'details are too long');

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
/** An item as the server has parsed it. */
export type ParsedItemInput = z.output<typeof itemInputSchema>;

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
  details: z.array(z.tuple([z.string(), z.string()])).optional(),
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

/** New order for items: their ids, first to last. Items not named keep their place. */
export const reorderItemsSchema = z.object({
  order: z.array(idSchema).min(1).max(LIMITS.itemsPerList),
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
  /** Something is placed, waiting, thrown out or in a pass (`hasBegun`). */
  started: z.boolean(),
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

/** A list someone else owns and this person was invited to rank. */
export const sharedListSummarySchema = listSummarySchema.extend({
  ownerName: z.string().nullable(),
});
export type SharedListSummary = z.infer<typeof sharedListSummarySchema>;

export const listSummariesSchema = z.object({
  lists: z.array(listSummarySchema),
  shared: z.array(sharedListSummarySchema),
});

export const saveRankingSchema = z.object({
  /** The version this edit was made from. 0 when nothing was saved yet. */
  expectedVersion: z.number().int().min(0),
  state: rankingStateSchema,
});
export type SaveRanking = z.infer<typeof saveRankingSchema>;

/** "Order them yourself": the version this was made from, like a save. */
export const orderYourselfSchema = z.object({
  expectedVersion: z.number().int().min(0),
});

// ---- Sharing: members and invites ----

export const memberNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(LIMITS.memberName)
  // Names are shown to other people and put in emails: no control characters.
  .refine((n) => !/[\u0000-\u001f\u007f]/.test(n), 'no control characters');

/** Where a member came from, as it was when they joined. */
export const joinedViaSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('link') }),
  /** `address` is null when the owner picked the person from another list. */
  z.object({ type: z.literal('email'), address: z.string().nullable() }),
]);
export type JoinedVia = z.infer<typeof joinedViaSchema>;

/** A list's one invite link. */
export const inviteLinkSchema = z.object({
  /** The secret in the link (`/j/<code>`): a 10-character code, or an older long token. */
  token: z.string(),
});

export const emailInviteSchema = z.object({
  /** Null for an invite chosen by name (from another list): the address stays on the server. */
  address: z.string().nullable(),
  /** The name the owner knows them by, for an invite chosen by name. */
  name: z.string().nullable(),
  /** Identifies the row. */
  id: z.string(),
  sentAt: timestamp,
  /** When someone joined with it, if they have. */
  joinedAt: timestamp.nullable(),
});
export type EmailInvite = z.infer<typeof emailInviteSchema>;

export const sendEmailInvitesSchema = z
  .object({
    emails: z
      .array(z.string().max(LIMITS.emailLength))
      .max(LIMITS.emailInvitesPerRequest)
      .optional(),
    /** Candidate ids from `invite-candidates`: people from the owner's other lists. */
    people: z
      .array(z.string().max(64))
      .max(LIMITS.emailInvitesPerRequest)
      .optional(),
  })
  .refine((b) => (b.emails?.length ?? 0) + (b.people?.length ?? 0) > 0, {
    message: 'Nobody to invite',
  });

export const inviteCandidateSchema = z.object({
  /** Opaque: only this list's invite endpoint understands it. */
  id: z.string(),
  name: z.string(),
  /** Only when the owner invited that address by email before. */
  email: z.string().nullable(),
  listId: idSchema,
  listName: z.string(),
});
export type InviteCandidate = z.infer<typeof inviteCandidateSchema>;

export const emailInviteResultSchema = z.object({
  /** Null for a person chosen by name. */
  address: z.string().nullable(),
  name: z.string().optional(),
  status: z.enum(['sent', 'failed', 'invalid', 'limit']),
  message: z.string().optional(),
});
export type EmailInviteResult = z.infer<typeof emailInviteResultSchema>;

/** How far someone has got with a list. */
export const personProgressSchema = z.object({
  /** Has saved a ranking (otherwise just joined). */
  started: z.boolean(),
  /** 0..100 */
  percent: z.number().int().min(0).max(100),
  /** Everything placed, nothing left. */
  done: z.boolean(),
  /** At least one item is in their ranked order (a swipe-only start has none). */
  placed: z.boolean(),
  /** Their ranking decides at least one pair, so it can count in Pick one and Pick top N (a swipe-only start does). */
  votes: z.boolean(),
  /** Items added since they last ranked, still to place. */
  newItems: z.number().int().min(0),
});
export type PersonProgress = z.infer<typeof personProgressSchema>;

export const personSchema = z.object({
  userId: idSchema,
  name: z.string(),
  joinedAt: timestamp,
  joinedVia: joinedViaSchema,
  progress: personProgressSchema,
});
export type Person = z.infer<typeof personSchema>;

export const peopleSchema = z.object({
  owner: z.object({
    userId: idSchema,
    name: z.string().nullable(),
    /** The owner's "I'm ranking too"; progress is null when off. */
    ranking: z.boolean(),
    progress: personProgressSchema.nullable(),
  }),
  members: z.array(personSchema),
  /** Null until the owner's screen first asks for one. */
  link: inviteLinkSchema.nullable(),
  emailInvites: z.array(emailInviteSchema),
  /** Email invites need the owner's confirmed address. */
  ownerHasEmail: z.boolean(),
  emailInvitesLeftToday: z.number().int().min(0),
});
export type People = z.infer<typeof peopleSchema>;

export const renameMemberSchema = z.object({ name: memberNameSchema });
export const updateMeSchema = z.object({
  name: memberNameSchema.nullable(),
});

export const membershipSchema = z.object({
  role: z.enum(['owner', 'member']),
  /** The member's name on this list (null for the owner). */
  name: z.string().nullable(),
});
export type Membership = z.infer<typeof membershipSchema>;

export const joinPreviewSchema = z.object({
  status: z.enum([
    'ok',
    'invalid',
    'used',
    /** The owner removed this person from the list: a link won't let them back in. */
    'removed',
    /** The list has its most members. */
    'listFull',
  ]),
  list: z
    .object({
      id: idSchema,
      name: z.string(),
      itemCount: z.number().int(),
      ownerName: z.string().nullable(),
    })
    .nullable(),
  joinMode: joinModeSchema.nullable(),
  /** Already in the list (or its owner): Join just opens it. */
  alreadyMember: z.boolean(),
  /** The list wants a confirmed email and this person hasn't confirmed one. */
  needsEmail: z.boolean(),
  /**
   * An email invite to an address that has an account: it joins that account,
   * so this browser has to sign in with the address to open the list.
   */
  signInRequired: z.boolean().optional(),
  /**
   * The address an email invite was sent to, to fill in the sign-in field.
   * Only for email invites, and only when the preview asks to sign in.
   */
  email: z.string().optional(),
});
export type JoinPreview = z.infer<typeof joinPreviewSchema>;

// ---- Results (draft mode) ----

export const draftAssignmentSchema = z.object({
  userId: idSchema,
  itemId: idSchema,
  /** The person's own rank for it (1 = their first choice); the unwanted tier is one past their longest list. */
  rank: z.number().int().min(1),
  unwanted: z.boolean(),
  /** Kept by the owner: this person gets this item, whatever the rounds say. */
  locked: z.boolean().optional(),
  /** Given out by "Hand them out", as a last resort after the rounds. */
  handedOut: z.boolean().optional(),
  /** The hand-out step (`DraftStep.id`) that gave it, for "Hand them out" and "Hand out more". */
  step: idSchema.optional(),
});
export type DraftAssignment = z.infer<typeof draftAssignmentSchema>;

const draftPerson = z.object({
  userId: idSchema,
  name: z.string(),
  /**
   * Set when the owner reads the run: this person is no longer in the list
   * (removed by the owner, or left). Their old result stays until a rerun.
   */
  gone: z.enum(['removed', 'left']).optional(),
});

/** "This person gets this item", set by the owner. Not tied to a round. */
export const draftLockSchema = z.object({
  userId: idSchema,
  itemId: idSchema,
  /** Set by the server: the hand-out step that gave this item when it was locked. It goes with that step. */
  step: idSchema.optional(),
});
export type DraftLock = z.infer<typeof draftLockSchema>;

/**
 * One hand-out after the rounds: "Hand them out" (leftovers as a last
 * resort) or "Hand out more" (a higher items-per-person limit). Steps are
 * kept in order; only the newest can be removed, which gives back exactly the
 * result before it.
 */
export const draftStepSchema = z.object({
  id: idSchema,
  kind: z.enum(['lastResort', 'more']),
  at: timestamp,
  /** Items it gave. */
  gave: z.number().int().min(0),
  /** "More" only: the items-per-person setting before and after, to restore on removal. */
  from: z
    .object({ items: draftSettingsSchema.shape.items, max: z.number().int() })
    .optional(),
  to: z
    .object({ items: draftSettingsSchema.shape.items, max: z.number().int() })
    .optional(),
});
export type DraftStep = z.infer<typeof draftStepSchema>;

export const draftRunSchema = z.object({
  runId: idSchema,
  ranAt: timestamp,
  seed: z.string(),
  /** The settings this run used (the list's draft settings may have changed since). */
  settings: draftSettingsSchema,
  /** Who was counted. */
  people: z.array(draftPerson),
  /** Who wasn't, and why. */
  leftOut: z.array(
    draftPerson.extend({ reason: z.enum(['notFinished', 'nothingPlaced']) }),
  ),
  counts: z.object({
    first: z.number().int(),
    second: z.number().int(),
    /** Third choice or later (not counting unwanted items). */
    later: z.number().int(),
    unwanted: z.number().int(),
    assigned: z.number().int(),
    /** Copies nobody got. */
    leftover: z.number().int(),
  }),
  /** The owner's locks. They survive reruns while they stay valid. */
  locks: z.array(draftLockSchema),
  /** "Hand them out" was used: the leftovers went out as a last resort. */
  handedOut: z.boolean(),
  /** Handing out the leftovers would give someone something. */
  canHandOut: z.boolean(),
  /** Everyone is at their limit and "Hand out more" would give someone something. */
  canHandMore: z.boolean(),
  /** The hand-outs made after the rounds, oldest first. */
  steps: z.array(draftStepSchema),
});
export type DraftRun = z.infer<typeof draftRunSchema>;

export const draftItemSchema = z.object({
  id: idSchema,
  label: z.string(),
  copies: z.number().int(),
  /** Copies nobody got. */
  left: z.number().int(),
});

// ---- Results (Pick one and Pick top N) ----

export const tieResolutionSchema = z.object({
  cut: z.number().int().min(1),
  tied: z.array(idSchema),
  chosen: z.array(idSchema),
  how: z.enum(['picked', 'random', 'all']),
  by: z.string(),
  at: timestamp,
  /** The seed of a random draw, so it can be explained. */
  seed: z.string().optional(),
});

export const votingRunSchema = z.object({
  runId: idSchema,
  ranAt: timestamp,
  seed: z.string(),
  /** Counted rankings that weren't finished too. */
  includeUnfinished: z.boolean(),
  people: z.array(draftPerson),
  leftOut: z.array(
    draftPerson.extend({ reason: z.enum(['notFinished', 'nothingPlaced']) }),
  ),
  /** Counted people who have only swiped (kept and thrown out, nothing ranked). */
  swipeOnly: z.number().int().min(0),
  resolutions: z.array(tieResolutionSchema),
  condorcetWinner: idSchema.nullable(),
});
export type VotingRun = z.infer<typeof votingRunSchema>;

export const votingEntrySchema = z.object({
  id: idSchema,
  label: z.string(),
  place: z.number().int().min(1),
  tied: z.boolean(),
  beat: z.number().int().min(0),
  losses: z.number().int().min(0),
  of: z.number().int().min(0),
});
export type VotingEntry = z.infer<typeof votingEntrySchema>;

/** The group ranking: best first, with who preferred what, by position in `order`. */
export const groupRankingSchema = z.object({
  order: z.array(votingEntrySchema),
  matrix: z.array(z.array(z.number().int().min(0))),
});
export type GroupRanking = z.infer<typeof groupRankingSchema>;

/** Each counted person's own order of the items they placed. */
export const byPersonSchema = z.array(
  z.object({ name: z.string(), items: z.array(z.string()) }),
);

export const ownerVotingSchema = z.object({
  run: votingRunSchema,
  ranking: groupRankingSchema,
  byPerson: byPersonSchema,
});
export type OwnerVoting = z.infer<typeof ownerVotingSchema>;

/** The owner's view of the latest run. */
export const ownerResultsSchema = z.object({
  /** Which kind the latest run is (null: none yet). */
  kind: z.enum(['draft', 'voting']).nullable().default(null),
  run: draftRunSchema.nullable(),
  /** Set for a Pick one or Pick top N run. */
  voting: ownerVotingSchema.nullable().default(null),
  assignments: z.array(draftAssignmentSchema),
  items: z.array(draftItemSchema),
  /** People whose ranking has changed since the run (or who joined). */
  changedSince: z.number().int().min(0),
  /** Locks a rerun had to drop, and why (only on the answer to a run). */
  dropped: z.array(
    z.object({ name: z.string(), label: z.string(), reason: z.string() }),
  ),
});
export type OwnerResults = z.infer<typeof ownerResultsSchema>;

const receivedSchema = z.object({
  itemId: idSchema,
  label: z.string(),
  rank: z.number().int(),
  unwanted: z.boolean(),
});
export type Received = z.infer<typeof receivedSchema>;

/** What a participant may see: nothing until shared, then their own, and everyone's when allowed. */
export const myResultsSchema = z.object({
  shared: z.boolean(),
  ranAt: timestamp.nullable(),
  /** Was counted in the run. */
  included: z.boolean(),
  mine: z.array(receivedSchema),
  /** Pick one and Pick top N: the group ranking, once shared. */
  voting: z
    .object({
      run: z.object({
        ranAt: timestamp,
        resolutions: z.array(tieResolutionSchema),
        condorcetWinner: idSchema.nullable(),
        peopleCount: z.number().int(),
      }),
      ranking: groupRankingSchema,
      /** This person's own favourite among the counted items, with its place. */
      mineTop: z
        .object({
          label: z.string(),
          place: z.number().int(),
          tied: z.boolean(),
        })
        .nullable(),
      /** Individual rankings, only when "Show everyone's rankings" is on. */
      byPerson: byPersonSchema.nullable(),
    })
    .nullable()
    .default(null),
  everyone: z
    .object({
      people: z.array(
        z.object({
          userId: idSchema,
          name: z.string(),
          items: z.array(receivedSchema),
        }),
      ),
      leftover: z.number().int(),
    })
    .nullable(),
});
export type MyResults = z.infer<typeof myResultsSchema>;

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

/** Which type the two files about to be uploaded are. */
export const presignImageSchema = z.object({
  contentType: z.enum(IMAGE_CONTENT_TYPES).default('image/webp'),
});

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
  'email_required',
  'invite_unavailable',
  'email_failed',
] as const;
export type ErrorCode = (typeof errorCodes)[number];

export const errorSchema = z.object({
  error: z.object({ code: z.enum(errorCodes), message: z.string() }),
});
export type ApiError = z.infer<typeof errorSchema>;
