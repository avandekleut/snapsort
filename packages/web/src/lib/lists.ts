import { useSyncExternalStore } from 'react';
import { addItems, removeItem, start, type SortState } from './insertion';

export interface Item {
  id: string;
  label: string;
  image?: string;
}

export interface List {
  id: string;
  name: string;
  items: Item[];
  sort: SortState;
  /** Earlier sort states, newest last, for undo. */
  history: SortState[];
  createdAt: string;
  updatedAt: string;
}

export interface NewItem {
  label: string;
  image?: string;
}

/**
 * Lists live in localStorage for now. The backend will replace this module,
 * so pages only use the functions and hooks it exports.
 */
const KEY = 'snapsort.lists.v1';
const HISTORY_LIMIT = 50;

let cache: List[] | null = null;
const listeners = new Set<() => void>();

function read(): List[] {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY) ?? '[]') as List[];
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

export function removeFromList(id: string, itemId: string) {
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
  write(read().filter((list) => list.id !== id));
}
