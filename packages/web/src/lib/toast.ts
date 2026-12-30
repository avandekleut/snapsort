import { useSyncExternalStore } from 'react';

/** How long an undo toast stays up. */
export const TOAST_MS = 6000;

export interface Toast {
  id: number;
  message: string;
  /** Puts things back. Called by the Undo button; `onDone` is then skipped. No Undo button without it. */
  undo?: () => void;
  /** `error` for something that went wrong (shown in the alert colour). */
  tone?: 'error';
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

/**
 * Tell someone something went wrong, in the same toast. Showing the message
 * that is already up does nothing, so a retry loop doesn't flicker it.
 */
export function showError(message: string): void {
  if (current?.message === message && current.tone === 'error') return;
  // Never push an undo toast away: its change would become final early.
  if (current?.undo) {
    waitingError = message;
    return;
  }
  showToast({ message, tone: 'error' });
}

/** An error that arrived while an undo toast was up; shown once it closes. */
let waitingError: string | null = null;
function showWaitingError() {
  const message = waitingError;
  waitingError = null;
  if (message && !current) showToast({ message, tone: 'error' });
}

/** A short note with no Undo (for example after a conflict was resolved). */
export function showNote(message: string): void {
  showToast({ message });
}

/** Close the toast (X, or its timer ran out): the change is final. */
export function closeToast(id?: number) {
  const old = current;
  if (!old || (id !== undefined && old.id !== id)) return;
  set(null);
  old.onDone?.();
  showWaitingError();
}

/** The Undo button: put things back and close the toast without finalising. */
export function undoToast() {
  const old = current;
  if (!old) return;
  set(null);
  old.undo?.();
  showWaitingError();
}

/** The toast showing now, if any (for tests and non-React code). */
export const getToast = () => current;

export function useToast(): Toast | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

/**
 * Where a screen full of cards wants the toast on a phone: a place in its
 * layout, just above its bottom bar, so it takes room instead of covering.
 */
let slot: HTMLElement | null = null;
const slotListeners = new Set<() => void>();
export function setToastSlot(element: HTMLElement | null): void {
  slot = element;
  slotListeners.forEach((l) => l());
}

export function useToastSlot(): HTMLElement | null {
  return useSyncExternalStore(
    (l) => {
      slotListeners.add(l);
      return () => slotListeners.delete(l);
    },
    () => slot,
  );
}
