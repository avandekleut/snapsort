import { Check, ThumbsDown, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { hasImage } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { detailRows } from '@/lib/details';
import { useStoredImage } from '@/lib/images';
import type { Item } from '@/lib/lists';
import { cn } from '@/lib/utils';

const MARK = 'snapsortDetail';

/**
 * Open/close state for an `ItemDetail`. Opening pushes a history entry so the
 * phone's back gesture closes the view instead of leaving the page.
 */
export function useItemDetail() {
  const [item, setItem] = useState<Item | null>(null);

  useEffect(() => {
    const onPop = () => setItem(null);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const open = useCallback((next: Item) => {
    if (!window.history.state?.[MARK])
      window.history.pushState({ ...window.history.state, [MARK]: true }, '');
    setItem(next);
  }, []);

  const close = useCallback(() => {
    setItem(null);
    if (window.history.state?.[MARK]) window.history.back();
  }, []);

  /** Hide the view without touching history, for when the page navigates on. */
  const hide = useCallback(() => setItem(null), []);

  return { item, open, close, hide };
}

/**
 * A full-screen look at one item: the whole image as large as fits, its label
 * and its details. With `onKeep` and `onOut` it also has the decision buttons
 * (the pass); without them it is read-only (the compare screen). Close with
 * the button, a swipe down, Escape or back.
 */
export function ItemDetail({
  item,
  onClose,
  onKeep,
  onOut,
  actions,
  sheet = false,
}: {
  item: Item | null;
  onClose: () => void;
  onKeep?: () => void;
  onOut?: () => void;
  /** Full-width buttons under the details (a sheet's actions). */
  actions?: ReactNode;
  /** A bottom sheet on phones and a centred dialog on desktop, not full screen. */
  sheet?: boolean;
}) {
  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // a control that handles Escape itself (the Move to field)
      if ((e.target as HTMLElement).closest?.('[data-own-escape]')) return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [item, onClose]);

  const body = item && (
    <DetailBody
      item={item}
      onClose={onClose}
      onKeep={onKeep}
      onOut={onOut}
      actions={actions}
      sheet={sheet}
    />
  );

  return (
    <AnimatePresence>
      {item && sheet && (
        <motion.div
          key={item.id}
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 md:items-center md:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <motion.div
            role="dialog"
            aria-modal
            aria-label={item.label}
            className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border bg-background will-change-transform md:max-h-[85dvh] md:max-w-md md:rounded-2xl"
            initial={{ y: 48 }}
            animate={{ y: 0 }}
            exit={{ y: 48 }}
            transition={{ duration: 0.16 }}
          >
            {body}
          </motion.div>
        </motion.div>
      )}
      {item && !sheet && (
        <motion.div
          key={item.id}
          role="dialog"
          aria-modal
          aria-label={item.label}
          className="fixed inset-0 z-[60] flex flex-col bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] will-change-transform"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ duration: 0.16 }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {body}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function DetailBody({
  item,
  onClose,
  onKeep,
  onOut,
  actions,
  sheet,
}: {
  item: Item;
  onClose: () => void;
  onKeep?: () => void;
  onOut?: () => void;
  actions?: ReactNode;
  sheet: boolean;
}) {
  const stored = useStoredImage(item.imageKey, 'full');
  const src = item.imageKey ? stored : item.image;
  const rows = detailRows(item);
  const decide = onKeep && onOut;
  const startY = useRef<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      // Swipe down anywhere on the image area to close (in a sheet, only
      // from the top of its scroll).
      onTouchStart={(e) => {
        const inField = (e.target as HTMLElement).closest('input');
        startY.current =
          inField || (sheet && (scroller.current?.scrollTop ?? 0) > 0)
            ? null
            : e.touches[0]!.clientY;
      }}
      onTouchEnd={(e) => {
        const from = startY.current;
        startY.current = null;
        if (from !== null && e.changedTouches[0]!.clientY - from > 90)
          onClose();
      }}
    >
      {sheet && (
        <div
          aria-hidden
          className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-border md:hidden"
        />
      )}
      <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-2">
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">
          {item.label}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Close"
        >
          <X />
        </Button>
      </div>
      <div
        ref={scroller}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
      >
        {hasImage(item) && src && (
          <div
            className={cn(
              'rounded-xl bg-muted',
              sheet ? 'h-52 shrink-0' : 'min-h-[40%] flex-1',
            )}
          >
            <img
              src={src}
              alt={item.label}
              draggable={false}
              className="size-full rounded-xl object-contain"
            />
          </div>
        )}
        {rows.length > 0 ? (
          <dl className="grid shrink-0 grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="min-w-0 break-words font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          !hasImage(item) &&
          !sheet && (
            <p className="m-auto text-3xl font-semibold text-balance">
              {item.label}
            </p>
          )
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-col gap-2 border-t px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {actions}
        </div>
      )}
      {decide && (
        <div className="flex shrink-0 gap-2 border-t px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <Button
            variant="secondary"
            size="lg"
            className="min-w-0 flex-1 basis-0"
            onClick={onOut}
          >
            <ThumbsDown /> Not interested
          </Button>
          <Button size="lg" className="min-w-0 flex-1 basis-0" onClick={onKeep}>
            <Check /> Keep
          </Button>
        </div>
      )}
    </div>
  );
}
