import { useSyncExternalStore } from 'react';
import { deleteImages, deleteUnusedImages } from './images';
import { newId } from './id';
import { newlyFired } from './milestones';
import {
  addItems,
  estimateQuestions,
  isDone,
  moveMidSort,
  progress,
  rankAgain,
  removeItem,
  start,
  type SortState,
} from './insertion';

export interface Item {
  id: string;
  label: string;
  /** A link to an image on another site. */
  image?: string;
  /** An uploaded image, by its key in the image store. */
  imageKey?: string;
  /** How many copies exist (rounds hand them out); 1 when missing. */
  copies?: number;
  /** Other facts about the item, such as a set number or category. */
  details?: Record<string, string>;
}

/** Per-list settings. A round's organiser will later be able to override them. */
export interface ListSettings {
  /** Show the progress sidebar while ranking. */
  sidebar: boolean;
  /** Offer to narrow new items down (keep or skip) before ranking them. */
  offerNarrowDown: boolean;
}

export const defaultSettings: ListSettings = {
  sidebar: true,
  offerNarrowDown: false,
};

/** Lists with more items than this get the "not interested" pass by default. */
export const PASS_THRESHOLD = 20;

/**
 * A "not interested" pass in progress. Kept items wait in `kept` until the
 * pass ends, so they are then ranked in random order, not swipe order.
 */
export interface Triage {
  /** Still to swipe, first one showing. */
  queue: string[];
  kept: string[];
  /** Swipes so far, newest last, for undo. */
  log: { id: string; keep: boolean }[];
}

/** What someone chose on the screen before ranking: swipe first, or rank all. */
export type RankChoice = 'narrow' | 'all';

/** A sort state saved for undo; `removed` is an item the step moved to not interested. */
export type HistoryEntry = SortState & { removed?: string | string[] };

/**
 * "Rank again" in progress: these ranked items were sent back through the
 * search. `before` is everything the run can change, so cancelling (or undoing
 * past its first answer) restores the list exactly. While it runs, `history`
 * holds only the run's own steps.
 */
export interface RankAgainRun {
  /** The items being ranked again, in the order they were picked. */
  ids: string[];
  before: {
    sort: SortState;
    milestones: number[];
    notInterested: string[];
    history: HistoryEntry[];
    lastAgain: { ids: string[] } | null;
  };
}

export interface List {
  id: string;
  name: string;
  items: Item[];
  settings: ListSettings;
  /** Items thrown out in a pass. Kept with the list, left out of ranking. */
  notInterested: string[];
  /** Set while a pass is running, else null. */
  triage: Triage | null;
  /** The choice made on the screen before ranking; null until it is made. */
  choice: RankChoice | null;
  sort: SortState;
  /** Progress milestones (percent) already announced; cleared by re-sort. */
  milestones: number[];
  /** Earlier sort states, newest last, for undo. */
  history: HistoryEntry[];
  /** Set while a "rank again" run is under way, else null. */
  again: RankAgainRun | null;
  /** Items a finished run placed; one undo reverses it. Null otherwise. */
  lastAgain: { ids: string[] } | null;
  createdAt: string;
  updatedAt: string;
}

export type NewItem = Omit<Item, 'id'>;

/**
 * Lists live in localStorage for now. The backend will replace this module,
 * so pages only use the functions and hooks it exports.
 */
const KEY = 'snapsort.lists.v1';

/** Fill in fields that lists saved by older versions don't have. */
function migrate(saved: List): List {
  // `notInterestedPass` was renamed `offerNarrowDown`.
  const { notInterestedPass, ...settings } = (saved.settings ??
    {}) as Partial<ListSettings> & { notInterestedPass?: boolean };
  const list = {
    ...saved,
    settings: {
      ...defaultSettings,
      ...settings,
      offerNarrowDown:
        settings.offerNarrowDown ??
        notInterestedPass ??
        defaultSettings.offerNarrowDown,
    },
    notInterested: saved.notInterested ?? [],
    triage: saved.triage ?? null,
    milestones: saved.milestones ?? [],
    again: saved.again ?? null,
    lastAgain: saved.lastAgain ?? null,
  };
  // A pass already under way was chosen by being started.
  return { ...list, choice: saved.choice ?? (list.triage ? 'narrow' : null) };
}
const HISTORY_LIMIT = 50;

let cache: List[] | null = null;
const listeners = new Set<() => void>();

function read(): List[] {
  if (cache) return cache;
  try {
    cache = (JSON.parse(localStorage.getItem(KEY) ?? '[]') as List[]).map(
      migrate,
    );
  } catch {
    cache = [];
  }
  return cache;
}

function write(lists: List[]) {
  cache = lists;
  localStorage.setItem(KEY, JSON.stringify(lists));
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) {
      cache = null;
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useLists(): List[] {
  return useSyncExternalStore(subscribe, read);
}

/** The current list, read straight from the store (never a stale render). */
export function getList(id: string): List | undefined {
  return read().find((list) => list.id === id);
}

export function useList(id: string): List | undefined {
  return useLists().find((list) => list.id === id);
}

function update(id: string, change: (list: List) => List) {
  write(
    read().map((list) =>
      list.id === id
        ? { ...change(list), updatedAt: new Date().toISOString() }
        : list,
    ),
  );
}

const toItems = (items: NewItem[]): Item[] =>
  items.map((item) => ({ ...item, id: newId() }));

export function createList(
  name: string,
  newItems: NewItem[],
  settings: Partial<ListSettings> = {},
): List {
  const items = toItems(newItems);
  const ids = items.map((item) => item.id);
  const pass = settings.offerNarrowDown ?? items.length > PASS_THRESHOLD;
  const now = new Date().toISOString();
  const list: List = {
    id: newId(),
    name,
    items,
    settings: { ...defaultSettings, ...settings, offerNarrowDown: pass },
    notInterested: [],
    triage: pass ? { queue: ids, kept: [], log: [] } : null,
    choice: null,
    sort: start(pass ? [] : ids),
    milestones: [],
    history: [],
    again: null,
    lastAgain: null,
    createdAt: now,
    updatedAt: now,
  };
  write([list, ...read()]);
  return list;
}

/** Milestones fired by moving from one sort state to another. */
function withMilestones(list: List, sort: SortState): number[] {
  if (list.again) return list.milestones; // no milestones for these runs
  const comparisons = estimateQuestions(
    sort.sorted.length + sort.pending.length,
  );
  const { fired } = newlyFired(
    comparisons,
    progress(list.sort),
    progress(sort),
    list.milestones,
  );
  return fired.length === list.milestones.length ? list.milestones : fired;
}

/** Replace the sort state, keeping the old one for undo. */
export function setSort(id: string, sort: SortState) {
  update(id, (list) =>
    finishRun({
      ...list,
      sort,
      milestones: withMilestones(list, sort),
      history: pushHistory(list, list.sort),
      lastAgain: null,
    }),
  );
}

/** A run keeps every step (cancel relies on the history being only its own). */
function pushHistory(list: List, entry: HistoryEntry): HistoryEntry[] {
  const history = [...list.history, entry];
  return list.again ? history : history.slice(-HISTORY_LIMIT);
}

/** When a rank-again run has placed everything, fold it into one undo step. */
function finishRun(list: List): List {
  const run = list.again;
  if (!run || !isDone(list.sort)) return list;
  const removed = list.notInterested.filter(
    (i) => !run.before.notInterested.includes(i),
  );
  const entry: HistoryEntry = {
    ...run.before.sort,
    ...(removed.length ? { removed } : {}),
  };
  const ids = run.ids.filter((i) => list.sort.sorted.includes(i));
  return {
    ...list,
    again: null,
    milestones: run.before.milestones,
    history: [...run.before.history, entry].slice(-HISTORY_LIMIT),
    lastAgain: ids.length ? { ids } : null,
  };
}

/**
 * Send ranked items back through the search from scratch, one after another
 * in random order. Needs a finished ranking. Returns whether a run started.
 */
export function startRankAgain(id: string, itemIds: string[]): boolean {
  const list = read().find((l) => l.id === id);
  if (!list || list.again || !isDone(list.sort)) return false;
  const ids = itemIds.filter((i) => list.sort.sorted.includes(i));
  if (ids.length === 0) return false;
  update(id, (l) => ({
    ...l,
    sort: rankAgain(l.sort, ids),
    history: [],
    lastAgain: null,
    again: {
      ids,
      before: {
        sort: l.sort,
        milestones: l.milestones,
        notInterested: l.notInterested,
        history: l.history,
        lastAgain: l.lastAgain,
      },
    },
  }));
  return true;
}

/** Abandon a run: the list goes back to exactly how it was before it. */
export function cancelRankAgain(id: string) {
  update(id, (list) => {
    const run = list.again;
    if (!run) return list;
    return {
      ...list,
      ...run.before,
      again: null,
    };
  });
}

/** Drag a ranked item to a new place, during ranking. One undo step. */
export function moveRanked(id: string, itemId: string, toIndex: number) {
  const list = read().find((l) => l.id === id);
  if (!list) return;
  const sort = moveMidSort(list.sort, itemId, toIndex);
  if (sort !== list.sort) setSort(id, sort);
}

export function updateSettings(id: string, change: Partial<ListSettings>) {
  update(id, (list) => ({
    ...list,
    settings: { ...list.settings, ...change },
  }));
}

export function undo(id: string) {
  // Undoing past a run's first answer cancels the run.
  const current = getList(id);
  if (current?.again && current.history.length === 0)
    return cancelRankAgain(id);
  update(id, (list) => {
    const previous = list.history.at(-1);
    if (!previous) return list;
    const { removed, ...sort } = previous;
    const gone = new Set(removed === undefined ? [] : [removed].flat());
    return {
      ...list,
      sort,
      notInterested: list.notInterested.filter((i) => !gone.has(i)),
      history: list.history.slice(0, -1),
      lastAgain: null,
    };
  });
}

/**
 * Mark an item as not interested while ranking: the one being placed or one
 * already ranked. One undo step puts everything back exactly.
 */
export function dismiss(id: string, itemId: string) {
  update(id, (list) => {
    const { sort } = list;
    if (!sort.pending.includes(itemId) && !sort.sorted.includes(itemId))
      return list;
    if (list.notInterested.includes(itemId)) return list;
    return finishRun({
      ...list,
      sort: removeItem(sort, itemId),
      milestones: withMilestones(list, removeItem(sort, itemId)),
      notInterested: [...list.notInterested, itemId],
      history: pushHistory(list, { ...sort, removed: itemId }),
      lastAgain: null,
    });
  });
}

/**
 * A list as it was, with its place on the home page, for undoing a re-sort, a
 * removal or a delete. Lists are never mutated, so keeping the object is enough.
 */
export interface ListSnapshot {
  list: List;
  index: number;
}

function snapshot(id: string): ListSnapshot | undefined {
  const lists = read();
  const index = lists.findIndex((l) => l.id === id);
  return index < 0 ? undefined : { list: lists[index]!, index };
}

/** The lists with a snapshot put back: replaces that list, or re-inserts it where it was. */
export function restoredLists(lists: List[], snap: ListSnapshot): List[] {
  if (lists.some((l) => l.id === snap.list.id))
    return lists.map((l) => (l.id === snap.list.id ? snap.list : l));
  const next = [...lists];
  next.splice(Math.min(snap.index, next.length), 0, snap.list);
  return next;
}

/** Undo a re-sort, a removal or a delete: the list goes back exactly as it was. */
export function restoreSnapshot(snap: ListSnapshot) {
  write(restoredLists(read(), snap));
}

/** Start the ranking again. Returns how the list was, for Undo. */
export function resort(id: string): ListSnapshot | undefined {
  const before = snapshot(id);
  update(id, (list) => ({
    ...list,
    sort: start(rankable(list)),
    milestones: [],
    history: [],
    again: null,
    lastAgain: null,
  }));
  return before;
}

/** Items that take part in ranking: not thrown out and not waiting in a pass. */
function rankable(list: List): string[] {
  const out = new Set([
    ...list.notInterested,
    ...(list.triage?.queue ?? []),
    ...(list.triage?.kept ?? []),
  ]);
  return list.items.map((i) => i.id).filter((i) => !out.has(i));
}

/** Whether the list still needs the person: a pass or ranking is unfinished. */
export function needsWork(list: List): boolean {
  return list.triage !== null || !isDone(list.sort);
}

/** The screen before ranking: narrow down first, or rank everything. */
export function chooseRanking(id: string, choice: RankChoice) {
  update(id, (list) => {
    const t = list.triage;
    if (!t) return { ...list, choice };
    if (choice === 'narrow') return { ...list, choice };
    return {
      ...list,
      choice,
      triage: null,
      sort: addItems(list.sort, [...t.kept, ...t.queue]),
      history: [],
      again: null,
      lastAgain: null,
    };
  });
}

/** Whether to show the screen before ranking. */
export function needsChoice(list: List): boolean {
  return (
    list.choice === null &&
    list.triage !== null &&
    list.triage.queue.length > 0 &&
    list.triage.log.length === 0
  );
}

/** Swipe the first item in the pass: keep it or throw it out. */
export function swipe(id: string, keep: boolean) {
  update(id, (list) => {
    const t = list.triage;
    const item = t?.queue[0];
    if (!t || item === undefined) return list;
    return {
      ...list,
      notInterested: keep ? list.notInterested : [...list.notInterested, item],
      triage: {
        queue: t.queue.slice(1),
        kept: keep ? [...t.kept, item] : t.kept,
        log: [...t.log, { id: item, keep }],
      },
    };
  });
}

/** Undo the last swipe. */
export function undoSwipe(id: string) {
  update(id, (list) => {
    const t = list.triage;
    const last = t?.log.at(-1);
    if (!t || !last) return list;
    return {
      ...list,
      notInterested: list.notInterested.filter((i) => i !== last.id),
      triage: {
        queue: [last.id, ...t.queue],
        kept: t.kept.filter((i) => i !== last.id),
        log: t.log.slice(0, -1),
      },
    };
  });
}

/** End the pass: the kept items go into ranking. Anything unswiped is kept. */
export function finishTriage(id: string) {
  update(id, (list) => {
    const t = list.triage;
    if (!t) return list;
    return {
      ...list,
      triage: null,
      sort: addItems(list.sort, [...t.kept, ...t.queue]),
      history: [],
      again: null,
      lastAgain: null,
    };
  });
}

/** Bring a thrown-out item back: it is placed with the existing ranking. */
export function restoreItem(id: string, itemId: string) {
  update(id, (list) => {
    if (!list.notInterested.includes(itemId)) return list;
    const t = list.triage;
    return {
      ...list,
      notInterested: list.notInterested.filter((i) => i !== itemId),
      triage: t ? { ...t, kept: [...t.kept, itemId] } : null,
      sort: t ? list.sort : addItems(list.sort, [itemId]),
      history: [],
      again: null,
      lastAgain: null,
    };
  });
}

export function addToList(id: string, newItems: NewItem[]) {
  const items = toItems(newItems);
  const ids = items.map((item) => item.id);
  update(id, (list) => {
    const t = list.triage;
    return {
      ...list,
      items: [...list.items, ...items],
      // With the pass on, new items are swiped through before being ranked.
      triage: list.settings.offerNarrowDown
        ? {
            queue: [...(t?.queue ?? []), ...ids],
            kept: t?.kept ?? [],
            log: t?.log ?? [],
          }
        : t,
      sort: list.settings.offerNarrowDown
        ? list.sort
        : addItems(list.sort, ids),
      history: [],
      again: null,
      lastAgain: null,
    };
  });
}

function imageKeys(items: Item[]): string[] {
  return items.flatMap((item) => (item.imageKey ? [item.imageKey] : []));
}

/** Set an item's uploaded image, replacing any earlier one. */
export function setItemImage(id: string, itemId: string, imageKey: string) {
  const old = read()
    .find((list) => list.id === id)
    ?.items.find((item) => item.id === itemId)?.imageKey;
  update(id, (list) => ({
    ...list,
    items: list.items.map((item) =>
      item.id === itemId ? { ...item, imageKey } : item,
    ),
  }));
  if (old) void deleteImages([old]);
}

/**
 * Take an item off the list. Returns how the list was, for Undo. Its image is
 * kept: call `discardImages` once the removal can no longer be undone.
 */
export function removeFromList(
  id: string,
  itemId: string,
): ListSnapshot | undefined {
  const before = snapshot(id);
  update(id, (list) => ({
    ...list,
    items: list.items.filter((item) => item.id !== itemId),
    notInterested: list.notInterested.filter((i) => i !== itemId),
    triage: list.triage && {
      queue: list.triage.queue.filter((i) => i !== itemId),
      kept: list.triage.kept.filter((i) => i !== itemId),
      log: list.triage.log.filter((l) => l.id !== itemId),
    },
    sort: removeItem(list.sort, itemId),
    history: [],
    again: null,
    lastAgain: null,
  }));
  return before;
}

export function renameList(id: string, name: string) {
  update(id, (list) => ({ ...list, name }));
}

/**
 * Delete a list. Returns it with its place, for Undo. Its images stay in the
 * image store: call `discardImages` once the delete can no longer be undone.
 */
export function deleteList(id: string): ListSnapshot | undefined {
  const before = snapshot(id);
  write(read().filter((l) => l.id !== id));
  return before;
}

/** Delete the stored images of these items. Called when an undo window ends. */
export function discardImages(items: Item[]) {
  void deleteImages(imageKeys(items));
}

/** Remove stored images no list uses, such as ones from an abandoned new list. */
export function cleanUpImages() {
  return deleteUnusedImages(new Set(read().flatMap((l) => imageKeys(l.items))));
}
