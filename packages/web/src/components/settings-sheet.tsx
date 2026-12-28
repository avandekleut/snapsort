import { useNavigate } from '@tanstack/react-router';
import { Lock, RotateCcw, Settings, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LeaveListButton } from '@/components/leave-list';
import { Button } from '@/components/ui/button';
import {
  resort,
  restartPass,
  restoreSnapshot,
  setNarrowDown,
  setSidebar,
  showsSidebar,
  type List,
  type ListSettings,
} from '@/lib/lists';
import { useMe } from '@/lib/me';
import { showToast } from '@/lib/toast';
import { useMediaQuery } from '@/lib/use-media-query';
import { cn } from '@/lib/utils';

const PHONE = '(max-width: 767px)';

/** Settings the organiser of a round has fixed: shown with a lock, not editable. */
export type LockedSettings = Partial<Record<keyof ListSettings, boolean>>;

/**
 * A gear button that opens a list's settings: a bottom sheet on phones, a
 * popover on desktop. Rounds reuse it, passing `locked` for settings the
 * organiser has fixed.
 */
export function SettingsSheet({
  list,
  locked = {},
  className,
  popoverSide = 'top',
}: {
  list: List;
  locked?: LockedSettings;
  className?: string;
  /** Which side of the button the desktop popover opens on. */
  popoverSide?: 'top' | 'bottom';
}) {
  const [open, setOpen] = useState(false);
  const phone = useMediaQuery(PHONE);
  const anchor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    function onDown(e: PointerEvent) {
      if (phone) return;
      if (e.target instanceof Node && !anchor.current?.contains(e.target))
        setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open, phone]);

  const body = (
    <SettingsBody list={list} locked={locked} onDone={() => setOpen(false)} />
  );

  return (
    <div ref={anchor} className="relative">
      <Button
        variant="ghost"
        size="icon"
        className={className}
        onClick={() => setOpen((o) => !o)}
        aria-label="Settings"
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <Settings />
      </Button>

      {!phone && open && (
        <div
          role="dialog"
          aria-label="Settings"
          className={cn(
            'absolute right-0 z-[60] w-80 rounded-xl border bg-card p-4 shadow-xl',
            popoverSide === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
          )}
        >
          {body}
        </div>
      )}

      {phone &&
        createPortal(
          <AnimatePresence>
            {open && (
              <>
                <motion.div
                  key="backdrop"
                  className="fixed inset-0 z-[60] bg-black/40"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setOpen(false)}
                />
                <motion.section
                  key="sheet"
                  role="dialog"
                  aria-label="Settings"
                  className="fixed inset-x-0 bottom-0 z-[70] flex max-h-[85dvh] flex-col gap-3 overflow-y-auto rounded-t-2xl border-t bg-card px-4 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl"
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', stiffness: 400, damping: 40 }}
                >
                  <div className="flex items-center justify-between">
                    <span className="size-9" />
                    <span className="h-1 w-10 rounded-full bg-muted-foreground/30" />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-9"
                      onClick={() => setOpen(false)}
                      aria-label="Close settings"
                    >
                      <X />
                    </Button>
                  </div>
                  {body}
                </motion.section>
              </>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}

function SettingsBody({
  list,
  locked,
  onDone,
}: {
  list: List;
  locked: LockedSettings;
  onDone: () => void;
}) {
  const me = useMe();
  // Settings belong to the owner: someone invited to rank sees them, locked.
  const notOwner = !!me.data && me.data.id !== list.ownerId;
  // The ranked list is each person's own choice; the rest is the owner's.
  if (notOwner) locked = { offerNarrowDown: true };

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold">Settings</h2>
      <Toggle
        label="Show the ranked list while ranking"
        hint="Beside the questions on larger screens; a “ranked” button on phones. Only for you."
        checked={showsSidebar(list)}
        onChange={(on) => setSidebar(list.id, on)}
      />
      <Toggle
        label="Offer to narrow down before ranking"
        hint="Swipe keep or skip on new items first, then rank only the keepers."
        checked={list.settings.offerNarrowDown}
        locked={locked.offerNarrowDown}
        onChange={(on) => setNarrowDown(list.id, on ? 'on' : 'off')}
      />
      <div className="flex flex-col gap-2 border-t pt-3">
        {list.triage && list.triage.log.length > 0 && (
          <RestartPassButton list={list} onDone={onDone} />
        )}
        <ResortButton list={list} onDone={onDone} />
        {notOwner && <LeaveListButton list={list} onDone={onDone} />}
      </div>
    </div>
  );
}

/** Clears the ranking and starts again at once; the toast's Undo puts the earlier ranking back. */
function useResort(list: List, onDone?: () => void) {
  const navigate = useNavigate();
  return function doResort() {
    onDone?.();
    const before = resort(list.id);
    void navigate({ to: '/lists/$listId/rank', params: { listId: list.id } });
    if (before)
      showToast({
        message: 'Ranking cleared',
        undo: () => {
          restoreSnapshot(before);
          void navigate({ to: '/lists/$listId', params: { listId: list.id } });
        },
      });
  };
}

/** Starts the swipe pass over; the toast's Undo puts the earlier swipes back. */
function RestartPassButton({
  list,
  onDone,
}: {
  list: List;
  onDone?: () => void;
}) {
  return (
    <Button
      variant="outline"
      className="w-full"
      onClick={() => {
        onDone?.();
        const before = restartPass(list.id);
        if (before)
          showToast({
            message: 'Pass restarted',
            undo: () => restoreSnapshot(before),
          });
      }}
    >
      <RotateCcw /> Restart the pass
    </Button>
  );
}

export function ResortButton({
  list,
  onDone,
}: {
  list: List;
  onDone?: () => void;
}) {
  const doResort = useResort(list, onDone);
  return (
    <Button variant="outline" className="w-full" onClick={doResort}>
      <RotateCcw /> Re-sort
    </Button>
  );
}

/** A quiet text link (Ranking tab, for everyone who has started): same action as Re-sort. */
export function StartOverLink({ list }: { list: List }) {
  const doResort = useResort(list);
  return (
    <button
      type="button"
      onClick={doResort}
      className="flex cursor-pointer items-center gap-1.5 self-center py-2 text-sm text-muted-foreground hover:text-foreground"
    >
      <RotateCcw className="size-3.5" /> Start over
    </button>
  );
}

export function Toggle({
  label,
  hint,
  checked,
  locked,
  onChange,
}: {
  label: string;
  hint: ReactNode;
  checked: boolean;
  locked?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label
      className={cn(
        'flex items-start gap-3 text-sm',
        locked ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
      )}
    >
      <input
        type="checkbox"
        className="mt-0.5 size-5 shrink-0 accent-primary"
        checked={checked}
        disabled={locked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="flex flex-col gap-0.5">
        <span className="flex items-center gap-1 font-medium">
          {label}
          {locked && <Lock className="size-3" aria-label="Locked" />}
        </span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}
