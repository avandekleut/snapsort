import {
  addItems,
  estimateQuestions,
  isDone,
  progress,
  remaining,
  removeItem,
  start,
} from './insertion';
import type {
  ListSettings,
  ListSummary,
  PersonProgress,
  RankingState,
} from './schemas';
import { ballotHasVotes, ballotOf } from './schulze';

/** The ids a state mentions as placed, waiting, thrown out or in a pass. */
function mentioned(state: RankingState): Set<string> {
  return new Set([
    ...state.sort.sorted,
    ...state.sort.pending,
    ...state.notInterested,
    ...(state.triage?.queue ?? []),
    ...(state.triage?.kept ?? []),
  ]);
}

/**
 * Checks a saved state against the list's items. Returns the first problem
 * found, or null. The schema has already checked shapes and sizes.
 */
export function validateRankingState(
  state: RankingState,
  itemIds: ReadonlySet<string>,
): string | null {
  const { sorted, pending, lo, hi } = state.sort;
  const seen = new Set<string>();
  for (const id of [...sorted, ...pending, ...state.notInterested]) {
    if (seen.has(id)) return `item ${id} appears more than once`;
    seen.add(id);
  }
  const all = [
    ...seen,
    ...(state.triage?.queue ?? []),
    ...(state.triage?.kept ?? []),
    ...(state.triage?.log.map((l) => l.id) ?? []),
  ];
  for (const id of all) {
    if (!itemIds.has(id)) return `item ${id} is not in this list`;
  }
  for (const id of [
    ...(state.triage?.queue ?? []),
    ...(state.triage?.kept ?? []),
  ]) {
    if (seen.has(id)) return `item ${id} is in the pass and also ranked`;
  }
  if (lo > hi || hi > sorted.length) return 'search range is outside the list';
  if (pending.length === 0 && (lo !== 0 || hi !== sorted.length)) {
    return 'a finished ranking has no search range';
  }
  const before = state.again?.before;
  const others = [
    ...(state.again?.ids ?? []),
    ...(state.lastAgain?.ids ?? []),
    ...(before?.sort.sorted ?? []),
    ...(before?.sort.pending ?? []),
    ...(before?.notInterested ?? []),
    ...(before?.lastAgain?.ids ?? []),
  ];
  for (const id of others) {
    if (!itemIds.has(id)) return `item ${id} is not in this list`;
  }
  if (
    before &&
    (before.sort.lo > before.sort.hi ||
      before.sort.hi > before.sort.sorted.length)
  )
    return 'search range is outside the list';
  return null;
}

/**
 * Brings a saved state in line with the list's current items: drops ids of
 * items deleted since, and reports items it doesn't mention (added since) for
 * the client to place. Pure and not saved: the next save writes it back.
 */
export function reconcileRankingState(
  state: RankingState,
  itemIds: ReadonlySet<string>,
): { state: RankingState; unplacedItemIds: string[] } {
  let sort = state.sort;
  for (const id of [...sort.sorted, ...sort.pending]) {
    if (!itemIds.has(id)) sort = removeItem(sort, id);
  }
  const keep = (id: string) => itemIds.has(id);
  const run = state.again;
  let before = run?.before;
  if (before) {
    let beforeSort = before.sort;
    for (const id of [...beforeSort.sorted, ...beforeSort.pending]) {
      if (!itemIds.has(id)) beforeSort = removeItem(beforeSort, id);
    }
    before = {
      ...before,
      sort: beforeSort,
      notInterested: before.notInterested.filter(keep),
      lastAgain: before.lastAgain && {
        ids: before.lastAgain.ids.filter(keep),
      },
    };
  }
  const next: RankingState = {
    ...state,
    sort,
    notInterested: state.notInterested.filter(keep),
    triage: state.triage && {
      queue: state.triage.queue.filter(keep),
      kept: state.triage.kept.filter(keep),
      log: state.triage.log.filter((l) => keep(l.id)),
    },
    again: run && before ? { ids: run.ids.filter(keep), before } : null,
    lastAgain: state.lastAgain && { ids: state.lastAgain.ids.filter(keep) },
  };
  const known = mentioned(next);
  return {
    state: next,
    unplacedItemIds: [...itemIds].filter((id) => !known.has(id)),
  };
}

/** The list facts a summary needs. */
export interface SummaryList {
  id: string;
  name: string;
  itemCount: number;
  /** Only the settings a summary reads. */
  settings: Pick<ListSettings, 'sidebar' | 'offerNarrowDown'>;
  updatedAt: string;
}

/**
 * What the home page shows of a list, from its saved state (null: never
 * ranked). Items the state doesn't mention count as unplaced and are put where
 * new items go: into the pass when the list offers one, else waiting to be
 * ranked. Used by the server's summary and by the app for lists it holds, so
 * the two agree.
 */
export function summarizeList(
  list: SummaryList,
  state: RankingState | null,
  rankedAt: string | null,
): ListSummary {
  const unplaced = Math.max(
    0,
    list.itemCount - (state ? mentioned(state).size : 0),
  );
  let sort = state?.sort ?? start([]);
  let inPass = state?.triage != null;
  if (unplaced > 0) {
    if (list.settings.offerNarrowDown) inPass = true;
    else
      sort = addItems(
        sort,
        Array.from({ length: unplaced }, (_, i) => `new${i}`),
      );
  }
  const left = remaining(sort);
  return {
    id: list.id,
    name: list.name,
    itemCount: list.itemCount,
    notInterestedCount: state?.notInterested.length ?? 0,
    started: hasBegun(state),
    placedCount: sort.sorted.length,
    done: !inPass && isDone(sort),
    inPass,
    progress: progress(sort),
    questionsLeft: left,
    updatedAt: list.updatedAt,
    rankedAt,
  };
}

/**
 * "Ask everyone to re-rank this item", for one person's state: the item goes
 * back to waiting, to be placed again by comparisons. A ranked or waiting item
 * leaves its place; one thrown out comes back from Not interested. An item
 * still in a narrow-down pass, or not mentioned, is left alone (they haven't
 * placed it yet). A "rank again" run in progress ends (its undo no longer
 * fits). Returns the same object when nothing changes.
 */
export function rerankItem(state: RankingState, itemId: string): RankingState {
  const inSort =
    state.sort.sorted.includes(itemId) || state.sort.pending.includes(itemId);
  const thrownOut = state.notInterested.includes(itemId);
  if (!inSort && !thrownOut) return state;
  const base = inSort ? removeItem(state.sort, itemId) : state.sort;
  return {
    ...state,
    sort: addItems(base, [itemId]),
    notInterested: state.notInterested.filter((id) => id !== itemId),
    again: null,
    lastAgain: null,
  };
}

/**
 * Progress during a narrow-down pass: swipes made, out of the swipes left plus
 * the comparisons expected for the items they are likely to keep (at their
 * keep rate so far). The few kept items already sorted don't count as done.
 */
function passProgress(triage: NonNullable<RankingState['triage']>): number {
  const swiped = triage.log.length;
  const left = triage.queue.length;
  const keepRate = swiped > 0 ? triage.kept.length / swiped : 1;
  const expectedKept = Math.round(triage.kept.length + left * keepRate);
  const total = swiped + left + estimateQuestions(expectedKept);
  return total === 0 ? 0 : swiped / total;
}

/**
 * How far a person is, for the owner's people list. `state` null: joined,
 * nothing saved. A saved state with nothing in it (or only deleted items) is
 * not started either.
 */
export function personProgress(
  itemIds: ReadonlySet<string>,
  state: RankingState | null,
): PersonProgress {
  const reconciled = state && reconcileRankingState(state, itemIds);
  if (!reconciled || !hasBegun(reconciled.state))
    return {
      started: false,
      percent: 0,
      done: false,
      placed: false,
      votes: false,
      newItems: 0,
    };
  const summary = summarizeList(
    {
      id: '',
      name: '',
      itemCount: itemIds.size,
      settings: { offerNarrowDown: false } as ListSettings,
      updatedAt: '',
    },
    reconciled.state,
    null,
  );
  return {
    started: true,
    percent: summary.done
      ? 100
      : Math.min(
          99,
          Math.floor(
            (reconciled.state.triage
              ? passProgress(reconciled.state.triage)
              : summary.progress) * 100,
          ),
        ),
    done: summary.done && !reconciled.state.triage,
    placed: reconciled.state.sort.sorted.length > 0,
    votes: ballotHasVotes(ballotOf(reconciled.state)),
    newItems: reconciled.unplacedItemIds.length,
  };
}

/**
 * Whether a person's ranking counts in a draft run: only if they placed at
 * least one item, and then if finished, or if unfinished rankings are
 * included. The run and the Results tab's "N people" line both use this.
 */
export function countsInDraft(
  p: Pick<PersonProgress, 'placed' | 'done'>,
  includeUnfinished: boolean,
): boolean {
  return p.placed && (p.done || includeUnfinished);
}

/**
 * Whether a person's ranking counts in a Pick one or Pick top N run: it must
 * decide at least one pair (a swipe-only start does), and be finished, or
 * unfinished rankings be included.
 */
export function countsInVoting(
  p: Pick<PersonProgress, 'votes' | 'done'>,
  includeUnfinished: boolean,
): boolean {
  return p.votes && (p.done || includeUnfinished);
}

/**
 * "Order them yourself": the state of someone who skips the comparisons and
 * takes the list's own order as their ranking, to drag from there. Every item
 * except the ones already thrown out is placed, nothing is waiting, no pass.
 * `itemIds` is the list's items in the list's own order.
 */
export function orderedInListOrder(
  state: RankingState | null,
  itemIds: readonly string[],
): RankingState {
  const out = new Set(state?.notInterested ?? []);
  const sorted = itemIds.filter((id) => !out.has(id));
  return {
    sort: { sorted, pending: [], lo: 0, hi: sorted.length, answered: 0 },
    notInterested: itemIds.filter((id) => out.has(id)),
    triage: null,
    sidebar: state?.sidebar ?? null,
    choice: null,
    milestones: [],
    again: null,
    lastAgain: null,
  };
}

/** Whether a state has begun: something placed, waiting, thrown out or in a pass. */
export function hasBegun(state: RankingState | null): boolean {
  return state !== null && (mentioned(state).size > 0 || state.choice !== null);
}
