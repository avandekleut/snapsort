import { Lock, LockOpen, UserRound, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DraftAssignment, DraftLock, OwnerResults } from 'shared';
import { RankChip } from '@/components/rank-chip';
import { Button } from '@/components/ui/button';
import { messageOf } from '@/lib/api';
import { setLocks } from '@/lib/results';
import { showError, showToast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const same = (a: DraftLock, b: DraftLock) =>
  a.userId === b.userId && a.itemId === b.itemId;

/**
 * What the owner can do with one assignment: lock it (this person keeps this
 * item whatever the rankings say), unlock it, or give the item to someone else
 * (which locks it to them). Each change reruns the stored snapshot, so
 * unlocking everything gives the original result back.
 */
export function AssignmentSheet({
  listId,
  results,
  assignment,
  onClose,
}: {
  listId: string;
  results: OwnerResults;
  assignment: DraftAssignment;
  onClose: () => void;
}) {
  const run = results.run!;
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = (id: string) =>
    run.people.find((p) => p.userId === id)?.name ?? 'Someone';
  const label =
    results.items.find((i) => i.id === assignment.itemId)?.label ?? 'Item';
  const mine: DraftLock = {
    userId: assignment.userId,
    itemId: assignment.itemId,
  };
  const locked = assignment.locked === true;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function change(next: DraftLock[], message: string) {
    const before = run.locks;
    setBusy(true);
    setError('');
    try {
      await setLocks(listId, next);
      showToast({
        message,
        undo: () => {
          setLocks(listId, before).catch((e) => showError(messageOf(e)));
        },
      });
      onClose();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const without = (l: DraftLock) => {
    const at = run.locks.findIndex((x) => same(x, l));
    return run.locks.filter((_, i) => i !== at);
  };

  return createPortal(
    <>
      <div className="fixed inset-0 z-[60] bg-black/40" onClick={onClose} />
      <section
        role="dialog"
        aria-label={`${label}, ${name(assignment.userId)}`}
        className="fixed inset-x-0 bottom-0 z-[70] mx-auto flex max-h-[85dvh] max-w-xl flex-col gap-3 overflow-y-auto rounded-t-2xl border-t bg-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="truncate text-lg font-semibold tracking-tight">
              {label}
            </h2>
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>{name(assignment.userId)}</span>
              <RankChip
                rank={assignment.rank}
                unwanted={assignment.unwanted}
                lastResort={assignment.handedOut === true}
              />
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="-mt-1 -mr-2 size-11 shrink-0"
            onClick={onClose}
            aria-label="Close"
          >
            <X />
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          {locked
            ? 'Locked: they keep this item, whatever the rankings say.'
            : 'Lock it to keep it with them when the draft is run again, or give it to someone else.'}
        </p>
        {picking ? (
          <ul
            aria-label="Give to"
            className="flex max-h-64 flex-col overflow-y-auto rounded-lg border"
          >
            {run.people
              .filter((p) => p.userId !== assignment.userId && !p.gone)
              .map((p) => (
                <li key={p.userId} className="border-b last:border-b-0">
                  <button
                    type="button"
                    disabled={busy}
                    className={cn(
                      'flex min-h-11 w-full cursor-pointer items-center gap-2 px-3 text-left text-sm',
                      'hover:bg-accent disabled:opacity-50',
                    )}
                    onClick={() =>
                      void change(
                        [
                          ...(locked ? without(mine) : run.locks),
                          { userId: p.userId, itemId: assignment.itemId },
                        ],
                        `Gave ${label} to ${p.name}`,
                      )
                    }
                  >
                    <UserRound className="size-4 text-muted-foreground" />
                    {p.name}
                  </button>
                </li>
              ))}
          </ul>
        ) : null}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-col items-end gap-2">
          {!picking && (
            <Button
              variant="outline"
              size="lg"
              disabled={busy || run.people.length < 2}
              onClick={() => setPicking(true)}
            >
              <UserRound /> Give to…
            </Button>
          )}
          <Button
            size="lg"
            disabled={busy}
            onClick={() =>
              void change(
                locked ? without(mine) : [...run.locks, mine],
                locked
                  ? `Unlocked ${label}`
                  : `Locked ${label} to ${name(assignment.userId)}`,
              )
            }
          >
            {locked ? <LockOpen /> : <Lock />} {locked ? 'Unlock' : 'Lock'}
          </Button>
        </div>
      </section>
    </>,
    document.body,
  );
}
