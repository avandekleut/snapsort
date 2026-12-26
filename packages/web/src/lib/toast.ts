import { useSyncExternalStore } from 'react';

/** How long an undo toast stays up. */
export const TOAST_MS = 6000;

export interface Toast {
  id: number;
  message: string;
  /** Puts things back. Called by the Undo button; `onDone` is then skipped. */
  undo: () => void;
  /** Called once when the toast goes away without Undo (dismissed, replaced, expired). */
  onDone?: () => void;
}

let current: Toast | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

function set(toast: Toast | null) {
  current = toast;
  listeners.forEach((l) => l());
}

/** Show an undo toast. A new one replaces the old, which counts as done. */
export function showToast(toast: Omit<Toast, 'id'>): number {
  const old = current;
  const id = nextId++;
  set({ ...toast, id });
  old?.onDone?.();
  return id;
}

/** Close the toast (X, or its timer ran out): the change is final. */
export function closeToast(id?: number) {
  const old = current;
  if (!old || (id !== undefined && old.id !== id)) return;
  set(null);
  old.onDone?.();
}

/** The Undo button: put things back and close the toast without finalising. */
export function undoToast() {
  const old = current;
  if (!old) return;
  set(null);
  old.undo();
}

export function useToast(): Toast | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
