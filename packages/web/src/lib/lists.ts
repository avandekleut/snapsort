import { useSyncExternalStore } from 'react';
import { deleteImages, deleteUnusedImages } from './images';
import {
  addItems,
  moveMidSort,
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
}

/** Per-list settings. A round's organiser will later be able to override them. */
export interface ListSettings {
  /** Show the progress sidebar while ranking. */
  sidebar: boolean;
}

export const defaultSettings: ListSettings = { sidebar: true };

export interface List {
  id: string;
  name: string;
  items: Item[];
  settings: ListSettings;
  sort: SortState;
  /** Earlier sort states, newest last, for undo. */
  history: SortState[];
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
function migrate(list: List): List {
  return { ...list, settings: { ...defaultSettings, ...list.settings } };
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
  items.map((item) => ({ ...item, id: crypto.randomUUID() }));

export function createList(name: string, newItems: NewItem[]): List {
  const items = toItems(newItems);
  const now = new Date().toISOString();
  const list: List = {
    id: crypto.randomUUID(),
    name,
    items,
    settings: { ...defaultSettings },
    sort: start(items.map((item) => item.id)),
    history: [],
    createdAt: now,
    updatedAt: now,
  };
  write([list, ...read()]);
  return list;
}

/** Replace the sort state, keeping the old one for undo. */
export function setSort(id: string, sort: SortState) {
  update(id, (list) => ({
    ...list,
    sort,
    history: [...list.history, list.sort].slice(-HISTORY_LIMIT),
  }));
}

/** Drag a ranked item to a new place, during ranking. One undo step. */
export function moveRanked(id: string, itemId: string, toIndex: number) {
  const list = read().find((l) => l.id === id);
  if (list) setSort(id, moveMidSort(list.sort, itemId, toIndex));
}

export function updateSettings(id: string, change: Partial<ListSettings>) {
  update(id, (list) => ({
    ...list,
    settings: { ...list.settings, ...change },
  }));
}

export function undo(id: string) {
  update(id, (list) => {
    const previous = list.history.at(-1);
    return previous
      ? { ...list, sort: previous, history: list.history.slice(0, -1) }
      : list;
  });
}

export function resort(id: string) {
  update(id, (list) => ({
    ...list,
    sort: start(list.items.map((item) => item.id)),
    history: [],
  }));
}

export function addToList(id: string, newItems: NewItem[]) {
  const items = toItems(newItems);
  update(id, (list) => ({
    ...list,
    items: [...list.items, ...items],
    sort: addItems(
      list.sort,
      items.map((item) => item.id),
    ),
    history: [],
  }));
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

export function removeFromList(id: string, itemId: string) {
  const item = read()
    .find((list) => list.id === id)
    ?.items.find((i) => i.id === itemId);
  if (item) void deleteImages(imageKeys([item]));
  update(id, (list) => ({
    ...list,
    items: list.items.filter((item) => item.id !== itemId),
    sort: removeItem(list.sort, itemId),
    history: [],
  }));
}

export function renameList(id: string, name: string) {
  update(id, (list) => ({ ...list, name }));
}

export function deleteList(id: string) {
  const list = read().find((l) => l.id === id);
  if (list) void deleteImages(imageKeys(list.items));
  write(read().filter((l) => l.id !== id));
}

/** Remove stored images no list uses, such as ones from an abandoned new list. */
export function cleanUpImages() {
  return deleteUnusedImages(new Set(read().flatMap((l) => imageKeys(l.items))));
}
