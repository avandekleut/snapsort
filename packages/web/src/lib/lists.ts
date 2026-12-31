import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import {
  addItems,
  defaultDraftSettings,
  type Details,
  type DraftSettings,
  type ResultsMode,
  estimateQuestions,
  imagePath,
  isDone,
  LIMITS,
  moveMidSort,
  orderedInListOrder,
  progress,
  rankAgain,
  removeItem,
  start,
  type Item as ServerItem,
  type JoinMode,
  type NarrowDown,
  type List as ServerList,
  type ListSummary,
  type SharedListSummary,
  summarizeList,
  type Ranking,
  type RankingState,
  type SortState,
} from 'shared';
import { api, ApiFailure, failure, messageOf } from './api';
import { uploadImage, type PreparedImage } from './images';
import { toItemInput } from './item-input';
import { newlyFired } from './milestones';
import {
  listKey,
  listsKey,
  meKey,
  noticeNewGuest,
  queryClient,
  sharedKey,
} from './query';
import {
  configureSync,
  flush,
  forget,
  forgetAll,
  isUnsaved,
  markDirty,
  setVersion,
  versionOf,
} from './ranking-sync';
import { closeToast, showError, showNote } from './toast';
import {
  dropUndo,
  keepOnlyUndo,
  loadUndo,
  sameSort,
  saveUndo,
} from './undo-store';

/** A picture's two sizes, as URLs (served from /img, or a local preview before upload). */
export interface Photo {
  full: string;
  thumb: string;
}

export interface Item {
  id: string;
  label: string;
  /** A link to an image on another site. */
  image?: string;
  /** An uploaded image, by its key; its files are in `photo`. */
  imageKey?: string;
  photo?: Photo;
  /** How many copies exist (rounds hand them out); 1 when missing. */
  copies?: number;
  /** Other facts about the item, such as a set number or category. */
  details?: Details;
}

/** Whatever shows a picture: an uploaded one first, then a link. */
export type Pictured = Pick<Item, 'label' | 'image' | 'photo'>;

/** Per-list settings. A round's organiser will later be able to override them. */
export interface ListSettings {
  /** Show the progress sidebar while ranking. */
  sidebar: boolean;
  /** Offer to narrow new items down (keep or skip) before ranking them. */
  offerNarrowDown: boolean;
  /** The owner's choice behind it: Auto follows the list's size when ranking starts. */
  narrowDown: NarrowDown;
  /** Who may join through an invite. */
  joinMode: JoinMode;
  /** The owner ranks too. */
  ownerRanks: boolean;
  /** People may order the items themselves instead of comparing them. */
  dragToOrder: boolean;
  /** What the Results tab decides: Draft, Pick one or Pick top N. */
  mode: ResultsMode;
  /** The N of Pick top N. */
  topN: number;
  /** The Results tab's draft settings (`includeUnfinished` also serves the voting modes). */
  draft: DraftSettings;
  /** Results are shown to everyone (off: only the owner sees them). */
  resultsShared: boolean;
  /** When shared: everyone sees everyone's results. */
  showEveryone: boolean;
}

export const defaultSettings: ListSettings = {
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
 * holds only the run's own steps. The server keeps `before` without its
 * `history` (undo stays in the browser).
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

/**
 * A list as the screens see it: the server's list and items, plus this
 * person's ranking state (saved on the server) and undo history (browser only).
 */
export interface List {
  id: string;
  /** Who made the list: only they can edit it. */
  ownerId: string;
  name: string;
  items: Item[];
  settings: ListSettings;
  /** Items thrown out in a pass. Kept with the list, left out of ranking. */
  notInterested: string[];
  /** Set while a pass is running, else null. */
  triage: Triage | null;
  /** The choice made on the screen before ranking; null until it is made. */
  choice: RankChoice | null;
  /**
   * This person's own choice to show the ranked list while ranking (saved with
   * their ranking); null follows the list's `settings.sidebar` default.
   */
  sidebar: boolean | null;
  sort: SortState;
  /** Progress milestones (percent) already announced; cleared by re-sort. */
  milestones: number[];
  /** Earlier sort states, newest last, for undo. Browser only. */
  history: HistoryEntry[];
  /** Set while a "rank again" run is under way, else null. */
  again: RankAgainRun | null;
  /** Items a finished run placed; one undo reverses it. Null otherwise. */
  lastAgain: { ids: string[] } | null;
  createdAt: string;
  updatedAt: string;
}

/** An item about to be created. A picture waits in `upload` until the item exists. */
export interface NewItem {
  label: string;
  image?: string;
  copies?: number;
  details?: Details;
  /** A resized picture to upload once the item exists. */
  upload?: PreparedImage;
  /** Shows that picture meanwhile (object URLs). */
  photo?: Photo;
}

const HISTORY_LIMIT = 50;

// ---- Building a List from what the server sends ----

function toItem(listId: string, s: ServerItem): Item {
  const hidden = hiddenPictures.has(s.id);
  return {
    id: s.id,
    label: s.label,
    copies: s.copies,
    ...(s.details ? { details: s.details } : {}),
    ...(s.image && !hidden ? { image: s.image } : {}),
    ...(s.imageKey && !hidden
      ? {
          imageKey: s.imageKey,
          photo: {
            full: imagePath(listId, s.imageKey, 'full'),
            thumb: imagePath(listId, s.imageKey, 'thumb'),
          },
        }
      : {}),
  };
}

/** Put items nobody has placed yet (new, or never ranked) where new items go. */
function placeNew(list: List, ids: readonly string[]): List {
  if (ids.length === 0) return list;
  const t = list.triage;
  const pass = list.settings.offerNarrowDown;
  return {
    ...list,
    // With the pass on, new items are swiped through before being ranked.
    triage: pass
      ? {
          queue: [...(t?.queue ?? []), ...ids],
          kept: t?.kept ?? [],
          log: t?.log ?? [],
        }
      : t,
    sort: pass ? list.sort : addItems(list.sort, ids),
    history: [],
    again: null,
    lastAgain: null,
  };
}

/**
 * The app's List from a server list, its items and this person's saved
 * ranking. Items the saved state doesn't mention (a brand-new list, or items
 * added from another device) are placed like added items; `changed` says so,
 * so the caller saves the result.
 */
export function buildList(
  row: ServerList,
  serverItems: readonly ServerItem[],
  ranking: Ranking,
): { list: List; changed: boolean } {
  const items = [...serverItems]
    .sort((a, b) => a.position - b.position)
    .map((s) => toItem(row.id, s));
  const s = ranking.state;
  let list: List = {
    id: row.id,
    ownerId: row.ownerId,
    name: row.name,
    items,
    settings: { ...defaultSettings, ...row.settings },
    notInterested: s?.notInterested ?? [],
    triage: s?.triage ?? null,
    choice: s?.choice ?? null,
    sidebar: s?.sidebar ?? null,
    sort: s?.sort ?? start([]),
    milestones: s?.milestones ?? [],
    history: [],
    again: s?.again
      ? { ids: s.again.ids, before: { ...s.again.before, history: [] } }
      : null,
    lastAgain: s?.lastAgain ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
  // Items nobody has placed yet join a running pass. Otherwise they wait:
  // for "Start ranking" on a new list, or the "new items to place" banner on a
  // list already ranked (see `unplacedIds`).
  const unplaced = new Set(ranking.unplacedItemIds);
  const ids = list.triage
    ? items.filter((i) => unplaced.has(i.id)).map((i) => i.id)
    : [];
  list = placeNew(list, ids);
  return { list, changed: ids.length > 0 };
}

/** What gets saved to the server: the ranking state without undo history. */
export function toRankingState(list: List): RankingState {
  return {
    sort: list.sort,
    notInterested: list.notInterested,
    triage: list.triage,
    sidebar: list.sidebar,
    choice: list.choice,
    milestones: list.milestones,
    again: list.again && {
      ids: list.again.ids,
      before: {
        sort: list.again.before.sort,
        milestones: list.again.before.milestones,
        notInterested: list.again.before.notInterested,
        lastAgain: list.again.before.lastAgain,
      },
    },
    lastAgain: list.lastAgain,
  };
}

/** Bring back this browser's undo steps, if they still lead to this ranking. */
function withUndo(list: List, changed: boolean): List {
  if (changed) return list;
  const blob = loadUndo<HistoryEntry>(list.id);
  if (!blob || !sameSort(blob.current, list.sort)) return list;
  return {
    ...list,
    history: blob.history,
    again: list.again && {
      ...list.again,
      before: { ...list.again.before, history: blob.againHistory },
    },
  };
}

// ---- The app's copy of the lists (the query cache) ----

const deleted = new Set<string>();
const deletedListeners = new Set<() => void>();
function setDeleted(id: string, on: boolean) {
  if (on) deleted.add(id);
  else deleted.delete(id);
  deletedVersion++;
  deletedListeners.forEach((l) => l());
}
let deletedVersion = 0;
function useDeletedVersion() {
  return useSyncExternalStore(
    (l) => {
      deletedListeners.add(l);
      return () => deletedListeners.delete(l);
    },
    () => deletedVersion,
  );
}

/** Counts changes made here, so a refetch that started earlier can be discarded. */
const changes = new Map<string, number>();
const changeCount = (id: string) => changes.get(id) ?? 0;

/** The current list, read straight from the cache (never a stale render). */
export function getList(id: string): List | undefined {
  if (deleted.has(id)) return undefined;
  return queryClient.getQueryData<List>(listKey(id));
}

/**
 * Replace the cached list with a change that is saved by its own request (item
 * order, a picture link). Counts as a change, so a refetch that started before
 * it is discarded, but it doesn't mark the ranking as unsaved.
 */
export const forgetHiddenPicture = (itemId: string) => {
  hiddenPictures.delete(itemId);
};

export function setListLocal(id: string, list: List) {
  queryClient.setQueryData(listKey(id), list);
  changes.set(id, changeCount(id) + 1);
}

function put(id: string, list: List, save: boolean) {
  queryClient.setQueryData(listKey(id), list);
  changes.set(id, changeCount(id) + 1);
  if (save) markDirty(id);
  saveUndo(id, () => {
    const now = getList(id) ?? list;
    return {
      history: now.history,
      againHistory: now.again?.before.history ?? [],
      current: now.sort,
    };
  });
}

function update(id: string, change: (list: List) => List, save = true) {
  const list = getList(id);
  if (!list) return;
  put(id, { ...change(list), updatedAt: new Date().toISOString() }, save);
}

/** The home page's rows (see useListSummaries). */
function summaries(): ListSummary[] {
  return queryClient.getQueryData<ListSummary[]>(listsKey) ?? [];
}

function setSummaries(change: (lists: ListSummary[]) => ListSummary[]) {
  queryClient.setQueryData<ListSummary[]>(listsKey, (old) => change(old ?? []));
}

/** A list's home row from what the app holds: same code as the server's summary. */
const toSummary = (list: List, rankedAt: string | null = null): ListSummary =>
  summarizeList(
    {
      id: list.id,
      name: list.name,
      itemCount: list.items.length,
      settings: list.settings,
      updatedAt: list.updatedAt,
    },
    toRankingState(list),
    rankedAt,
  );

// ---- Loading ----

async function fetchBuilt(id: string) {
  const [listRes, rankRes] = await Promise.all([
    api.lists[':id'].$get({ param: { id } }),
    api.lists[':id'].ranking.$get({ param: { id } }),
  ]);
  if (!listRes.ok) throw await failure(listRes);
  if (!rankRes.ok) throw await failure(rankRes);
  const { list, items } = await listRes.json();
  const { ranking } = await rankRes.json();
  return { ...buildList(list, items, ranking), version: ranking.version };
}

/** The query for one list: fetched once, then owned by the app. */
export const listQuery = (id: string) => ({
  queryKey: listKey(id),
  queryFn: async (): Promise<List> => {
    const built = await fetchBuilt(id);
    setVersion(id, built.version);
    if (built.changed) markDirty(id);
    return withUndo(built.list, built.changed);
  },
});

async function fetchSummaries(): Promise<ListSummary[]> {
  const res = await api.lists.summary.$get();
  if (!res.ok) throw await failure(res);
  const { lists, shared } = await res.json();
  keepOnlyUndo(new Set([...lists, ...shared].map((l) => l.id)));
  queryClient.setQueryData(sharedKey, shared);
  return lists;
}

export type LoadStatus = 'loading' | 'error' | 'missing' | 'ready';

/** One list, with whether it is still loading, failed, or does not exist. */
export function useListState(id: string): {
  list: List | undefined;
  status: LoadStatus;
  error: unknown;
  retry: () => void;
} {
  useDeletedVersion();
  const q = useQuery(listQuery(id));
  const gone = deleted.has(id);
  const status: LoadStatus = gone
    ? 'missing'
    : q.data
      ? 'ready'
      : q.isError
        ? q.error instanceof ApiFailure && q.error.notFound
          ? 'missing'
          : 'error'
        : 'loading';
  return {
    list: gone ? undefined : q.data,
    status,
    error: q.error,
    retry: () => void q.refetch(),
  };
}

export function useList(id: string): List | undefined {
  return useListState(id).list;
}

/**
 * The home page's lists, newest first: one request for every list's name,
 * size and progress. Lists this app holds (ranked or edited here, maybe not
 * saved yet) are summarized from the app's copy, so the page is right the
 * moment you come back from ranking.
 */
export function useListSummaries(): {
  lists: ListSummary[];
  /** Lists other people invited this person to. */
  shared: SharedListSummary[];
  status: 'loading' | 'error' | 'ready';
  retry: () => void;
} {
  useDeletedVersion();
  const all = useQuery({
    queryKey: listsKey,
    queryFn: fetchSummaries,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const sharedRows = useQuery({
    queryKey: sharedKey,
    queryFn: () => [] as SharedListSummary[],
    enabled: false,
    staleTime: Infinity,
  });
  const lists = (all.data ?? [])
    .filter((l) => !deleted.has(l.id))
    .map((l) => {
      const mine = getList(l.id);
      return mine ? toSummary(mine, l.rankedAt) : l;
    });
  const shared = (sharedRows.data ?? []).map((l) => {
    const mine = getList(l.id);
    return mine
      ? { ...toSummary(mine, l.rankedAt), ownerName: l.ownerName }
      : l;
  });
  return {
    lists,
    shared,
    status: all.data ? 'ready' : all.isError ? 'error' : 'loading',
    retry: () => void all.refetch(),
  };
}

// ---- Saving the ranking (see ranking-sync.ts) ----

configureSync({
  state: (id) => {
    const list = getList(id);
    return list && toRankingState(list);
  },
  conflict: adoptServerState,
});

/** Another tab or device saved first: take the server's ranking (and items) as they are. */
async function adoptServerState(id: string, current: Ranking) {
  try {
    const res = await api.lists[':id'].$get({ param: { id } });
    if (!res.ok) throw await failure(res);
    const { list: row, items } = await res.json();
    const { list, changed } = buildList(row, items, current);
    setVersion(id, current.version);
    put(id, list, changed);
    showNote('Updated from another tab or device');
  } catch (error) {
    showError(`Couldn't update the list: ${messageOf(error)}`);
  }
}

/**
 * Look at the server again, for when the page comes back into view. Skipped
 * while anything here is unsaved or changed meanwhile, so it never costs an answer.
 */
export async function refreshList(id: string) {
  if (deleted.has(id) || isUnsaved(id) || !getList(id)) return;
  const seen = changeCount(id);
  try {
    const built = await fetchBuilt(id);
    const now = getList(id);
    if (!now || isUnsaved(id) || changeCount(id) !== seen) return;
    built.list.items = built.list.items.map((item) => {
      const photo = item.photo ? undefined : uploading.get(item.id);
      return photo ? { ...item, photo } : item;
    });
    if (
      built.version === versionOf(id) &&
      !built.changed &&
      JSON.stringify(built.list.items) === JSON.stringify(now.items) &&
      built.list.name === now.name
    )
      return;
    setVersion(id, built.version);
    const list = sameSort(now.sort, built.list.sort)
      ? {
          ...built.list,
          history: now.history,
          again: built.list.again &&
            now.again && {
              ...built.list.again,
              before: {
                ...built.list.again.before,
                history: now.again.before.history,
              },
            },
        }
      : built.list;
    put(id, list, built.changed);
  } catch {
    // Quiet: this was only a refresh.
  }
}

/** Refresh every list the app holds. */
export function refreshAll() {
  // The home page's rows, if it is showing.
  void queryClient.invalidateQueries({ queryKey: listsKey });
  for (const q of queryClient.getQueryCache().findAll({ queryKey: ['list'] }))
    void refreshList(q.queryKey[1] as string);
}

/** Forget everything held for the current session (sign-in and sign-out change who owns the lists). */
export function resetSession() {
  forgetAll();
  deleted.clear();
  changes.clear();
  hiddenPictures.clear();
  for (const q of queryClient.getQueryCache().findAll({ queryKey: ['list'] }))
    dropUndo(q.queryKey[1] as string);
  queryClient.removeQueries({ queryKey: ['list'] });
  queryClient.removeQueries({ queryKey: listsKey });
  queryClient.removeQueries({ queryKey: sharedKey });
}

// ---- Creating lists and adding items ----

/** Items in the order the server returns them, with pictures still waiting shown as previews. */
function withPreviews(
  listId: string,
  server: readonly ServerItem[],
  entered: readonly NewItem[],
): Item[] {
  return server.map((s, i) => {
    const item = toItem(listId, s);
    const photo = entered[i]?.photo;
    return photo && entered[i]?.upload ? { ...item, photo } : item;
  });
}

async function postItemBatches(
  listId: string,
  inputs: ReturnType<typeof toItemInput>[],
): Promise<ServerItem[]> {
  const added: ServerItem[] = [];
  for (let i = 0; i < inputs.length; i += LIMITS.itemsPerRequest) {
    const res = await api.lists[':id'].items.$post({
      param: { id: listId },
      json: { items: inputs.slice(i, i + LIMITS.itemsPerRequest) },
    });
    if (!res.ok) throw await failure(res);
    added.push(...(await res.json()).items);
  }
  return added;
}

/** Create a list on the server (an extra request per 500 items) and open it here. */
export async function createList(
  name: string,
  newItems: NewItem[],
  settings: Partial<ListSettings> = {},
): Promise<List> {
  const offer = settings.offerNarrowDown ?? newItems.length > PASS_THRESHOLD;
  const inputs = newItems.map(toItemInput);
  const res = await api.lists.$post({
    json: {
      name: name.slice(0, LIMITS.listName),
      items: inputs.slice(0, LIMITS.itemsPerRequest),
      settings: { ...settings, offerNarrowDown: offer },
    },
  });
  if (!res.ok) throw await failure(res);
  const created = await res.json();
  // Before the list is shown: whose it is decides what its page offers.
  await noticeNewGuest();
  let server = created.items;
  try {
    server = [
      ...server,
      ...(await postItemBatches(
        created.list.id,
        inputs.slice(LIMITS.itemsPerRequest),
      )),
    ];
  } catch (error) {
    // Don't leave half a list behind.
    await api.lists[':id']
      .$delete({ param: { id: created.list.id } })
      .catch(() => {});
    throw error;
  }
  const id = created.list.id;
  const { list } = buildList(
    { ...created.list, itemCount: server.length },
    server,
    {
      version: 0,
      state: null,
      unplacedItemIds: server.map((s) => s.id),
      updatedAt: null,
    },
  );
  const shown = { ...list, items: withPreviews(id, server, newItems) };
  setVersion(id, 0);
  put(id, shown, true);
  setSummaries((lists) => [
    toSummary(shown),
    ...lists.filter((l) => l.id !== id),
  ]);
  void uploadPictures(
    id,
    server.flatMap((s, i) => {
      const entered = newItems[i];
      return entered?.upload
        ? [{ itemId: s.id, image: entered.upload, preview: entered.photo }]
        : [];
    }),
  );
  return shown;
}

interface PictureJob {
  itemId: string;
  image: PreparedImage;
  /** Preview URLs to free once the real picture shows. */
  preview?: Photo | undefined;
}

/** Previews of pictures still uploading, by item, for a refresh in between. */
const uploading = new Map<string, Photo>();

/** Upload pictures a few at a time; each shows up when its upload is attached. */
async function uploadPictures(listId: string, jobs: PictureJob[]) {
  let failed = 0;
  let why = '';
  let next = 0;
  for (const job of jobs)
    if (job.preview) uploading.set(job.itemId, job.preview);
  const gone = (itemId: string) =>
    !getList(listId)?.items.some((i) => i.id === itemId);
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++]!;
      try {
        // Removed (Undo) while waiting its turn.
        if (gone(job.itemId)) continue;
        const item = await uploadImage(listId, job.itemId, job.image);
        patchPicture(listId, toItem(listId, item));
        if (job.preview) {
          URL.revokeObjectURL(job.preview.full);
          URL.revokeObjectURL(job.preview.thumb);
        }
      } catch (error) {
        // Removed during the upload, here or elsewhere: nothing to report.
        const removed =
          error instanceof ApiFailure && error.code === 'not_found';
        if (!removed && !gone(job.itemId)) {
          failed++;
          why = messageOf(error);
        }
      } finally {
        uploading.delete(job.itemId);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, worker));
  if (failed)
    showError(
      failed === 1
        ? `One picture couldn't be uploaded. ${why} Open that item to try again.`
        : `${failed} pictures couldn't be uploaded. ${why} Open those items to try again.`,
    );
}

/** Swap in the server's version of one item (a new picture) without touching ranking or undo. */
function patchItem(listId: string, item: Item) {
  const list = getList(listId);
  if (!list) return;
  put(
    listId,
    { ...list, items: list.items.map((i) => (i.id === item.id ? item : i)) },
    false,
  );
}

/**
 * Take only the picture from the server's version of an item: a name typed
 * while it uploaded may be newer than the answer.
 */
function patchPicture(listId: string, server: Item) {
  const item = getList(listId)?.items.find((i) => i.id === server.id);
  if (!item) return;
  const { photo: _photo, image: _image, imageKey: _key, ...rest } = item;
  const { photo, image, imageKey } = server;
  patchItem(listId, {
    ...rest,
    ...(photo ? { photo } : {}),
    ...(image ? { image } : {}),
    ...(imageKey ? { imageKey } : {}),
  });
}

/** Set an item's picture (upload, then attach), replacing any earlier one. */
export async function setItemImage(
  listId: string,
  itemId: string,
  image: PreparedImage,
) {
  // A new picture: the removed one is not coming back.
  hiddenPictures.delete(itemId);
  patchPicture(
    listId,
    toItem(listId, await uploadImage(listId, itemId, image)),
  );
}

/**
 * Add items to the list on the server. They join a running pass; otherwise
 * they wait to be placed (`placeUnplaced`, or Start ranking on a new list).
 */
export async function addToList(
  id: string,
  newItems: NewItem[],
): Promise<Item[]> {
  const server = await postItemBatches(id, newItems.map(toItemInput));
  const items = withPreviews(id, server, newItems);
  update(id, (list) => {
    const grown = { ...list, items: [...list.items, ...items] };
    return list.triage
      ? placeNew(
          grown,
          items.map((i) => i.id),
        )
      : grown;
  });
  void uploadPictures(
    id,
    server.flatMap((s, i) => {
      const entered = newItems[i];
      return entered?.upload
        ? [{ itemId: s.id, image: entered.upload, preview: entered.photo }]
        : [];
    }),
  );
  return items;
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
  const list = getList(id);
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
  const list = getList(id);
  if (!list) return;
  const sort = moveMidSort(list.sort, itemId, toIndex);
  if (sort !== list.sort) setSort(id, sort);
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

// ---- Undoable destructive actions ----

/**
 * A list as it was, with its place on the home page, for undoing a re-sort, a
 * removal or a delete. Lists are never mutated, so keeping the object is enough.
 */
export interface ListSnapshot {
  list: List;
  index: number;
}

function snapshot(id: string): ListSnapshot | undefined {
  const list = getList(id);
  if (!list) return undefined;
  const visible = summaries().filter((l) => !deleted.has(l.id));
  return {
    list,
    index: Math.max(
      0,
      visible.findIndex((l) => l.id === id),
    ),
  };
}

/** Undo a re-sort, a removal or a delete: the list goes back exactly as it was. */
export function restoreSnapshot(snap: ListSnapshot) {
  const { list } = snap;
  const wasDeleted = deleted.has(list.id);
  if (wasDeleted) {
    setDeleted(list.id, false);
    setSummaries((lists) => {
      if (lists.some((l) => l.id === list.id)) return lists;
      const next = [...lists];
      next.splice(Math.min(snap.index, next.length), 0, toSummary(list));
      return next;
    });
  }
  put(list.id, list, true);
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

/** Items in no bucket: not ranked, queued, kept or thrown out. New items wait here. */
export function unplacedIds(list: List): string[] {
  const known = new Set([
    ...list.sort.sorted,
    ...list.sort.pending,
    ...list.notInterested,
    ...(list.triage?.queue ?? []),
    ...(list.triage?.kept ?? []),
  ]);
  return list.items.map((i) => i.id).filter((id) => !known.has(id));
}

/** Whether this person has begun ranking the list (a brand-new list hasn't). */
export function hasStarted(list: List): boolean {
  return (
    list.choice !== null ||
    list.triage !== null ||
    list.sort.sorted.length > 0 ||
    list.sort.pending.length > 0 ||
    list.notInterested.length > 0
  );
}

/** Put the waiting items where new items go: into the swipe pass if it is on, otherwise into the ranking. */
export function placeUnplaced(id: string) {
  update(id, (l) => placeNew(l, unplacedIds(l)));
}

/**
 * Start ranking a new list: its items are placed. Above PASS_THRESHOLD items
 * the narrow-down pass is offered (the setting is turned on).
 */
export function startRanking(id: string) {
  const list = getList(id);
  if (!list || hasStarted(list)) return;
  if (
    list.settings.narrowDown === 'auto' &&
    list.items.length > PASS_THRESHOLD &&
    !list.settings.offerNarrowDown
  ) {
    // Only the owner may change the list's settings; for a participant the
    // offer holds in their own copy (their swipe pass is saved with their ranking).
    const me = queryClient.getQueryData<{ id: string } | null>(meKey);
    if (me?.id === list.ownerId) updateSettings(id, { offerNarrowDown: true });
    else
      update(
        id,
        (l) => ({ ...l, settings: { ...l.settings, offerNarrowDown: true } }),
        false,
      );
  }
  placeUnplaced(id);
}

/**
 * "Order them yourself": skip the comparisons and take the list's own order
 * as this person's ranking, to drag from there. The server does it (and
 * refuses when the owner turned it off); the app's copy follows once it has
 * said yes. Returns how the list was, for Undo; undefined when it didn't
 * happen (an error is shown).
 */
export async function orderYourself(
  id: string,
): Promise<ListSnapshot | undefined> {
  const before = snapshot(id);
  if (!before || hasStarted(before.list)) return undefined;
  try {
    await flush(id);
    const res = await api.lists[':id'].ranking['order-yourself'].$post({
      param: { id },
      json: { expectedVersion: versionOf(id) },
    });
    if (!res.ok) throw await failure(res);
    const body = await res.json();
    setVersion(id, body.version);
    const state = orderedInListOrder(
      toRankingState(before.list),
      before.list.items.map((i) => i.id),
    );
    update(
      id,
      (list) => ({
        ...list,
        sort: state.sort,
        notInterested: state.notInterested,
        triage: null,
        choice: null,
        milestones: [],
        history: [],
        again: null,
        lastAgain: null,
      }),
      false,
    );
    return before;
  } catch (error) {
    showError(`Couldn't order the list: ${messageOf(error)}`);
    return undefined;
  }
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

/**
 * Start the swipe pass over: every item the pass has seen (swiped either way,
 * or still waiting) goes back in the queue in the list's own order, and the
 * ones thrown out in it are no longer thrown out. Items thrown out before the
 * pass (not part of it) stay out. Returns how the list was, for Undo.
 */
export function restartPass(id: string): ListSnapshot | undefined {
  const before = snapshot(id);
  const t = before?.list.triage;
  if (!before || !t) return undefined;
  const seen = new Set([...t.log.map((l) => l.id), ...t.queue]);
  const thrown = new Set(t.log.filter((l) => !l.keep).map((l) => l.id));
  update(id, (list) => ({
    ...list,
    notInterested: list.notInterested.filter((i) => !thrown.has(i)),
    triage: {
      queue: list.items.map((i) => i.id).filter((i) => seen.has(i)),
      kept: [],
      log: [],
    },
  }));
  return before;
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

/**
 * Take an item off the list. Returns how the list was, for Undo. The server
 * still has the item: call `finishRemove` once the removal can no longer be undone.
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

/** The removal is final: delete the item (and its picture) on the server. */
export async function finishRemove(listId: string, item: Item) {
  try {
    const res = await api.lists[':id'].items[':itemId'].$delete(
      { param: { id: listId, itemId: item.id } },
      { init: { keepalive: true } },
    );
    if (!res.ok && res.status !== 404) throw await failure(res);
  } catch (error) {
    showError(`Couldn't remove ${item.label}: ${messageOf(error)}`);
  }
}

/** Changes to settings and name go to the server in order, one at a time. */
const patches = new Map<string, Promise<unknown>>();

/** Resolves when the settings and name changes sent so far for a list have reached the server. */
export const whenSaved = (id: string): Promise<unknown> =>
  (patches.get(id) ?? Promise.resolve()).catch(() => {});

function patchList(
  id: string,
  body: { name?: string; settings?: Partial<ListSettings> },
  revert: () => void,
) {
  const run = async () => {
    try {
      const res = await api.lists[':id'].$patch({ param: { id }, json: body });
      if (!res.ok) throw await failure(res);
      const { list } = await res.json();
      setSummaries((lists) =>
        lists.map((l) => (l.id === id ? { ...l, name: list.name } : l)),
      );
    } catch (error) {
      if (error instanceof ApiFailure && error.notFound) return;
      revert();
      showError(`Couldn't save that change: ${messageOf(error)}`);
    }
  };
  patches.set(id, (patches.get(id) ?? Promise.resolve()).then(run, run));
}

export function updateSettings(id: string, change: Partial<ListSettings>) {
  const before = getList(id)?.settings;
  if (!before) return;
  update(
    id,
    (list) => ({ ...list, settings: { ...list.settings, ...change } }),
    false,
  );
  if (Object.keys(change).length === 0) return;
  patchList(id, { settings: change }, () =>
    update(id, (list) => ({ ...list, settings: before }), false),
  );
}

/**
 * The owner's Auto / On / Off for the narrow-down pass. On and Off are kept as
 * chosen; Auto is on above PASS_THRESHOLD items.
 */
export function setNarrowDown(id: string, mode: NarrowDown) {
  const list = getList(id);
  if (!list) return;
  const offer =
    mode === 'auto' ? list.items.length > PASS_THRESHOLD : mode === 'on';
  updateSettings(id, { narrowDown: mode, offerNarrowDown: offer });
  // Turning it off ends the pass under way: what was kept and what wasn't
  // swiped yet go on to ranking; what was thrown out stays out.
  if (!offer && list.triage) finishTriage(id);
}

/** Whether the ranked list shows while this person ranks: their own choice, else the list's default. */
export function showsSidebar(list: List): boolean {
  return list.sidebar ?? list.settings.sidebar;
}

/** Show or hide the ranked list for this person only; it is saved with their ranking. */
export function setSidebar(id: string, on: boolean) {
  update(id, (list) => ({ ...list, sidebar: on }));
}

export function renameList(id: string, name: string) {
  const before = getList(id)?.name;
  if (before === undefined) return;
  update(id, (list) => ({ ...list, name }), false);
  patchList(id, { name }, () =>
    update(id, (list) => ({ ...list, name: before }), false),
  );
}

/**
 * Delete a list. Returns it with its place, for Undo. It is hidden at once;
 * the server still has it: call `finishDelete` once the delete can no longer
 * be undone.
 */
export function deleteList(id: string): ListSnapshot | undefined {
  const before = snapshot(id);
  if (!before) return undefined;
  setDeleted(id, true);
  setSummaries((lists) => lists.filter((l) => l.id !== id));
  return before;
}

/** Deletes still on their way to the server. */
const deleting = new Set<Promise<void>>();

/**
 * Make the visitor's own copies of the sample lists. Asking again makes
 * nothing new.
 */
export async function createSamples() {
  // A sample deleted a moment ago must be gone before it can be made again.
  closeToast();
  await Promise.all(deleting);
  const res = await api.lists.samples.$post();
  if (!res.ok) throw await failure(res);
  await noticeNewGuest();
  await queryClient.invalidateQueries({ queryKey: listsKey });
}

/** The delete is final: delete the list, its items and pictures on the server. */
export function finishDelete(snap: ListSnapshot): Promise<void> {
  const done = sendDelete(snap).finally(() => deleting.delete(done));
  deleting.add(done);
  return done;
}

async function sendDelete(snap: ListSnapshot) {
  const id = snap.list.id;
  forget(id);
  try {
    const res = await api.lists[':id'].$delete(
      { param: { id } },
      { init: { keepalive: true } },
    );
    if (!res.ok && res.status !== 404) throw await failure(res);
    dropUndo(id);
    queryClient.removeQueries({ queryKey: listKey(id) });
    // The home rows may have been fetched while the server still had the list
    // (after an Undo, or on coming back home during the toast): without this
    // the row would show again as soon as the hidden mark is cleared.
    setSummaries((lists) => lists.filter((l) => l.id !== id));
    setDeleted(id, false);
    void queryClient.invalidateQueries({ queryKey: listsKey });
  } catch (error) {
    // Still there on the server: show it again rather than lose track of it.
    restoreSnapshot(snap);
    showError(`Couldn't delete ${snap.list.name}: ${messageOf(error)}`);
  }
}

/**
 * Leave a list someone else owns: the server drops the membership and ranking,
 * and this app forgets the list so it leaves the home page at once.
 */
export async function leaveList(id: string) {
  await flush(id).catch(() => {});
  const res = await api.lists[':id'].membership.$delete({ param: { id } });
  if (!res.ok && res.status !== 404) throw await failure(res);
  forget(id);
  dropUndo(id);
  queryClient.removeQueries({ queryKey: listKey(id) });
  queryClient.setQueryData<SharedListSummary[]>(sharedKey, (old) =>
    (old ?? []).filter((l) => l.id !== id),
  );
  setSummaries((lists) => lists.filter((l) => l.id !== id));
  void queryClient.invalidateQueries({ queryKey: listsKey });
}

/** Delete a list at once, with no undo (replacing the sample lists). */
export async function deleteListNow(id: string) {
  forget(id);
  const res = await api.lists[':id'].$delete({ param: { id } });
  if (!res.ok && res.status !== 404) throw await failure(res);
  dropUndo(id);
  queryClient.removeQueries({ queryKey: listKey(id) });
  setSummaries((lists) => lists.filter((l) => l.id !== id));
}

/** Save anything waiting before the page goes (also called when signing out). */
export function saveAll() {
  return Promise.all(
    queryClient
      .getQueryCache()
      .findAll({ queryKey: ['list'] })
      .map((q) => flush(q.queryKey[1] as string)),
  );
}

/** For tests: put a built list in the cache as if it had been loaded. */
export function seedList(list: List): List {
  queryClient.setQueryData(listKey(list.id), list);
  setSummaries((lists) => [toSummary(list), ...lists]);
  return list;
}

// ---- Editing items (the edit screen) ----

export interface ItemChange {
  label?: string;
  copies?: number;
  /** null clears the details. */
  details?: Details | null;
}

/** Edit an item's label, copies or details. Shown at once; put back if the server refuses. */
export function updateItem(listId: string, itemId: string, change: ItemChange) {
  const before = getList(listId)?.items.find((i) => i.id === itemId);
  if (!before) return;
  const { details, ...rest } = change;
  const next: Item = { ...before, ...rest };
  if (details === null) delete next.details;
  else if (details) next.details = details;
  patchItem(listId, next);
  void (async () => {
    try {
      const res = await api.lists[':id'].items[':itemId'].$patch({
        param: { id: listId, itemId },
        json: {
          ...(change.label !== undefined ? { label: change.label } : {}),
          ...(change.copies !== undefined ? { copies: change.copies } : {}),
          ...(details !== undefined ? { details } : {}),
        },
      });
      if (!res.ok) throw await failure(res);
    } catch (error) {
      if (error instanceof ApiFailure && error.notFound) return;
      patchItem(listId, before);
      showError(`Couldn't save ${before.label}: ${messageOf(error)}`);
    }
  })();
}

/**
 * Pictures taken off here that the server still has, because the toast can
 * bring them back. Whatever is read from the server leaves them out meanwhile.
 */
const hiddenPictures = new Map<
  string,
  Pick<Item, 'image' | 'imageKey' | 'photo'>
>();

/**
 * Hide an item's picture (an uploaded one and any linked one). `undo` puts it
 * back; `finish` deletes it on the server, once it can no longer be undone.
 * Both do nothing once a new picture has been set.
 */
export function hidePicture(listId: string, itemId: string) {
  const item = getList(listId)?.items.find((i) => i.id === itemId);
  if (!item) return undefined;
  const { photo, image, imageKey, ...rest } = item;
  if (!photo && !image) return undefined;
  const picture = {
    ...(photo ? { photo } : {}),
    ...(image ? { image } : {}),
    ...(imageKey ? { imageKey } : {}),
  };
  hiddenPictures.set(itemId, picture);
  patchItem(listId, rest);

  const current = () => hiddenPictures.get(itemId) === picture;
  const putBack = () => {
    hiddenPictures.delete(itemId);
    const now = getList(listId)?.items.find((i) => i.id === itemId);
    if (now) patchItem(listId, { ...now, ...picture });
  };
  return {
    undo() {
      if (current()) putBack();
    },
    async finish() {
      if (!current()) return;
      const param = { id: listId, itemId };
      // It may be closing the page that ends the toast.
      const options = { init: { keepalive: true } };
      try {
        const res = imageKey
          ? await api.lists[':id'].items[':itemId'].image.$delete(
              { param },
              options,
            )
          : await api.lists[':id'].items[':itemId'].$patch(
              { param, json: { image: null } },
              options,
            );
        if (!res.ok && res.status !== 404) throw await failure(res);
        if (current()) hiddenPictures.delete(itemId);
      } catch (error) {
        if (!current()) return;
        putBack();
        showError(`Couldn't remove the picture. ${messageOf(error)}`);
      }
    },
  };
}
