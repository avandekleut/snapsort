import { Link } from '@tanstack/react-router';
import { Check, ChevronLeft, ThumbsDown, Undo2 } from 'lucide-react';
import {
  animate,
  motion,
  useMotionValue,
  useTransform,
  type MotionValue,
  type PanInfo,
  useReducedMotion,
} from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CopiesPill } from '@/components/copies-pill';
import { SettingsSheet } from '@/components/settings-sheet';
import { ItemDetail, useItemDetail } from '@/components/item-detail';
import { detailsSummary } from '@/lib/details';
import { ToastSlot } from '@/components/toast-host';
import { FittedImage, hasImage } from '@/components/thumb';
import { isTap } from '@/lib/gesture';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { preload } from '@/lib/preload';
import {
  finishTriage,
  swipe,
  undoSwipe,
  type Item,
  type List,
  type Triage,
} from '@/lib/lists';

/** Drag further than this many pixels, or flick faster than this, to commit. */
const DISTANCE = 100;
const VELOCITY = 500;

/** How a card is shown: the live one, the one waiting underneath, or one flying off. */
type Role = 'current' | 'next' | 'exit';

/**
 * The "not interested" pass: one item at a time. Swipe right (or →) to keep,
 * left (or ←) to throw it out; tap the picture for the full detail.
 *
 * Smoothness: the current, next and flying-off cards are all the same mounted
 * component (keyed by item), so a decision only changes a prop: no card is
 * unmounted and rebuilt (which re-decoded the image and re-rasterised its
 * blurred backdrop mid-gesture). Drag, rotation, stamps and tints run on
 * motion values, with no React state per frame.
 */
export function PassScreen({ list }: { list: List }) {
  const triage = list.triage as Triage;
  const byId = new Map(list.items.map((item) => [item.id, item]));
  const itemId = triage.queue[0];
  const item = itemId ? byId.get(itemId) : undefined;
  const total = triage.log.length + triage.queue.length;
  // Decisions are recorded at once; the card flies off on its own afterwards.
  const [exiting, setExiting] = useState<Record<string, boolean>>({});
  const detail = useItemDetail();
  const dragX = useMotionValue(0);
  const keepTint = useTransform(dragX, [0, DISTANCE], [0, 0.22]);
  const outTint = useTransform(dragX, [-DISTANCE, 0], [0.22, 0]);

  const decide = useCallback(
    (keep: boolean) => {
      if (!item) return;
      setExiting((all) => ({ ...all, [item.id]: keep }));
      swipe(list.id, keep);
    },
    [item, list.id],
  );

  const nextId = triage.queue[1];
  // Stable order (the list's own), so React never moves a card's DOM node.
  const roles = new Map<string, Role>();
  for (const id of Object.keys(exiting)) roles.set(id, 'exit');
  if (itemId) roles.set(itemId, 'current');
  if (nextId) roles.set(nextId, 'next');
  const cards = list.items.filter((i) => roles.has(i.id));

  useEffect(() => {
    for (const id of triage.queue.slice(0, 4)) preload(byId.get(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triage.queue[0], triage.queue[1], triage.queue[2], triage.queue[3]]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('input, textarea') || detail.item) return;
      if (e.key === 'ArrowRight' || e.key === 'k') decide(true);
      else if (e.key === 'ArrowLeft' || e.key === 'n') decide(false);
      else if (e.key === 'Backspace' || e.key === 'z') undoSwipe(list.id);
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [decide, list.id, detail.item]);

  const kept = triage.kept.length;
  const out = triage.log.length - kept;

  return (
    <div className="fixed inset-0 z-30 flex h-dvh flex-col overflow-hidden overscroll-none bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] select-none">
      <motion.div
        aria-hidden
        style={{ opacity: outTint }}
        className="pointer-events-none absolute inset-0 -z-10 bg-destructive"
      />
      <motion.div
        aria-hidden
        style={{ opacity: keepTint }}
        className="pointer-events-none absolute inset-0 -z-10 bg-keep"
      />
      <header className="flex shrink-0 flex-col gap-1.5 px-3 pt-2 pb-1.5">
        <div className="flex items-center justify-between gap-3 text-sm">
          <Link
            to="/lists/$listId"
            params={{ listId: list.id }}
            className="flex min-w-0 items-center gap-1 font-medium hover:underline"
          >
            <ChevronLeft className="size-4 shrink-0" />
            <span className="truncate">{list.name}</span>
          </Link>
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {triage.log.length} of {total} sorted
          </span>
        </div>
        <Progress value={total === 0 ? 1 : triage.log.length / total} />
      </header>

      {item ? (
        <>
          <p className="shrink-0 px-3 text-center text-sm text-muted-foreground">
            Swipe right to keep, left if you’re not interested
          </p>
          <main className="relative flex min-h-0 flex-1 items-stretch justify-center p-3">
            <div className="relative w-full max-w-xl">
              {cards.map((card) => (
                <SwipeCard
                  key={card.id}
                  item={card}
                  role={roles.get(card.id)!}
                  keep={exiting[card.id]}
                  dragX={dragX}
                  onDecide={decide}
                  onOpen={detail.open}
                  onGone={() =>
                    setExiting(({ [card.id]: _gone, ...rest }) => rest)
                  }
                />
              ))}
            </div>
          </main>
        </>
      ) : (
        <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">All sorted</h1>
          <p className="text-muted-foreground">
            Keeping {kept}, not interested in {out}.
            {kept > 1 &&
              ' Next you pick between two at a time to rank the rest.'}
          </p>
          <Button
            size="lg"
            className="w-full sm:w-auto"
            onClick={() => finishTriage(list.id)}
          >
            {kept > 1 ? 'Start ranking' : 'Done'}
          </Button>
        </main>
      )}

      <ItemDetail
        item={detail.item}
        onClose={detail.close}
        onKeep={() => {
          detail.close();
          decide(true);
        }}
        onOut={() => {
          detail.close();
          decide(false);
        }}
      />

      <ToastSlot />

      <footer className="flex shrink-0 items-center justify-between gap-1 border-t px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <Button
          variant="ghost"
          size="icon"
          className="size-10 shrink-0"
          onClick={() => undoSwipe(list.id)}
          disabled={triage.log.length === 0}
          aria-label="Undo"
        >
          <Undo2 />
        </Button>
        <Button
          variant="secondary"
          size="lg"
          className="min-w-0 flex-1 basis-0 gap-1.5 px-1.5 max-[339px]:text-[13px] max-[399px]:[&_svg]:hidden"
          disabled={!item}
          onClick={() => decide(false)}
          aria-label="Not interested"
        >
          <ThumbsDown /> Not interested
        </Button>
        <Button
          size="lg"
          className="min-w-0 flex-1 basis-0 gap-1.5 px-1.5 max-[339px]:text-[13px] max-[399px]:[&_svg]:hidden"
          disabled={!item}
          onClick={() => decide(true)}
          aria-label="Keep"
        >
          <Check /> Keep
        </Button>
        <SettingsSheet list={list} className="size-10 shrink-0" />
      </footer>
    </div>
  );
}

function SwipeCard({
  item,
  role,
  keep,
  dragX,
  onDecide,
  onOpen,
  onGone,
}: {
  item: Item;
  role: Role;
  keep: boolean | undefined;
  dragX: MotionValue<number>;
  onDecide: (keep: boolean) => void;
  onOpen: (item: Item) => void;
  onGone: () => void;
}) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-300, 300], [-12, 12]);
  const keepOpacity = useTransform(x, [20, DISTANCE], [0, 1]);
  const outOpacity = useTransform(x, [-DISTANCE, -20], [1, 0]);
  const press = useRef<{ x: number; y: number; t: number } | null>(null);
  const current = role === 'current';
  const reduced = useReducedMotion();

  // Share the drag position with the page, for the background tint.
  useEffect(() => {
    if (!current) return;
    dragX.set(x.get());
    const stop = x.on('change', (v) => dragX.set(v));
    return () => {
      stop();
      dragX.set(0);
    };
  }, [current, x, dragX]);

  // A card flies off when decided, and comes back (undo) to the middle.
  useEffect(() => {
    if (role === 'exit') {
      const controls = animate(x, keep ? 700 : -700, {
        duration: reduced ? 0.01 : 0.18,
        ease: 'easeIn',
        onComplete: onGone,
      });
      return () => controls.stop();
    }
    if (x.get() !== 0)
      animate(x, 0, { type: 'spring', stiffness: 500, damping: 40 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, keep]);

  function onDragEnd(_: PointerEvent, info: PanInfo) {
    const { x: dx } = info.offset;
    const { x: v } = info.velocity;
    if (dx > DISTANCE || (dx > 40 && v > VELOCITY)) onDecide(true);
    else if (dx < -DISTANCE || (dx < -40 && v < -VELOCITY)) onDecide(false);
  }

  return (
    <motion.div
      className="absolute inset-0 touch-none will-change-transform"
      style={{
        x,
        rotate,
        zIndex: role === 'exit' ? 20 : current ? 10 : 5,
        pointerEvents: current ? 'auto' : 'none',
      }}
      drag={current ? 'x' : false}
      dragSnapToOrigin
      dragElastic={0.9}
      dragConstraints={{ left: 0, right: 0 }}
      onDragEnd={onDragEnd}
      onPointerDown={(e) => {
        press.current = { x: e.clientX, y: e.clientY, t: performance.now() };
      }}
      onPointerUp={(e) => {
        const p = press.current;
        press.current = null;
        if (
          p &&
          current &&
          isTap(e.clientX - p.x, e.clientY - p.y, performance.now() - p.t)
        )
          onOpen(item);
      }}
      initial={false}
      animate={
        role === 'next'
          ? { scale: 0.95, opacity: 0.6 }
          : { scale: 1, opacity: 1 }
      }
      transition={{ duration: 0.18, ease: 'easeOut' }}
    >
      <CardFace item={item}>
        <motion.span
          style={{ opacity: keepOpacity }}
          className="pointer-events-none absolute top-4 left-4 -rotate-12 rounded-lg border-2 border-keep bg-card/80 px-3 py-1 text-lg font-bold tracking-wide text-keep uppercase"
        >
          Keep
        </motion.span>
        <motion.span
          style={{ opacity: outOpacity }}
          className="pointer-events-none absolute top-4 right-4 rotate-12 rounded-lg border-2 border-destructive bg-card/80 px-3 py-1 text-lg font-bold tracking-wide text-destructive uppercase"
        >
          Not interested
        </motion.span>
      </CardFace>
    </motion.div>
  );
}

function CardFace({
  item,
  children,
}: {
  item: Item;
  children?: React.ReactNode;
}) {
  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-xl border bg-card shadow-md">
      {hasImage(item) ? (
        <>
          <FittedImage item={item} className="min-h-0 flex-1" />
          <div className="flex shrink-0 items-start gap-2 p-3">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="line-clamp-2 text-lg font-medium break-words">
                {item.label}
              </span>
              <CardDetails item={item} />
            </div>
            <CopiesPill copies={item.copies} className="mt-1" />
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <span className="text-3xl font-semibold break-words text-balance">
              {item.label}
            </span>
            <CardDetails item={item} className="text-base" />
          </div>
          <CopiesPill
            copies={item.copies}
            className="absolute right-3 bottom-3"
          />
        </>
      )}
      {children}
    </div>
  );
}

/** The item's details under its name, quietly, as on the Items tab. */
function CardDetails({ item, className }: { item: Item; className?: string }) {
  const text = detailsSummary(item.details);
  if (!text) return null;
  return (
    <span
      className={cn('line-clamp-2 text-sm text-muted-foreground', className)}
    >
      {text}
    </span>
  );
}
