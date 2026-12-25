import { Link } from '@tanstack/react-router';
import { Check, ChevronLeft, Undo2, X } from 'lucide-react';
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useTransform,
  type MotionValue,
  type PanInfo,
} from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SettingsSheet } from '@/components/settings-sheet';
import { hasImage, Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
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

/** A card that has been decided and is flying off while the next one is live. */
type Exiting = { key: number; item: Item; keep: boolean; from: number };

/**
 * The "not interested" pass: one item at a time. Swipe right (or →) to keep,
 * left (or ←) to throw it out.
 */
export function PassScreen({ list }: { list: List }) {
  const triage = list.triage as Triage;
  const byId = new Map(list.items.map((item) => [item.id, item]));
  const itemId = triage.queue[0];
  const item = itemId ? byId.get(itemId) : undefined;
  const total = triage.log.length + triage.queue.length;
  // Decisions are recorded at once; the card flies off on its own afterwards.
  const [exiting, setExiting] = useState<Exiting[]>([]);
  const nextKey = useRef(0);
  const dragX = useMotionValue(0);
  const keepTint = useTransform(dragX, [0, DISTANCE], [0, 0.22]);
  const outTint = useTransform(dragX, [-DISTANCE, 0], [0.22, 0]);

  const decide = useCallback(
    (keep: boolean, from = 0) => {
      if (!item) return;
      setExiting((all) => [
        ...all,
        { key: nextKey.current++, item, keep, from },
      ]);
      swipe(list.id, keep);
    },
    [item, list.id],
  );

  useEffect(() => {
    for (const id of triage.queue.slice(0, 3)) preload(byId.get(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triage.queue[0], triage.queue[1], triage.queue[2]]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('input, textarea')) return;
      if (e.key === 'ArrowRight' || e.key === 'k') decide(true);
      else if (e.key === 'ArrowLeft' || e.key === 'n') decide(false);
      else if (e.key === 'Backspace' || e.key === 'z') undoSwipe(list.id);
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [decide, list.id]);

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
              {triage.queue[1] && byId.get(triage.queue[1]) && (
                <div className="absolute inset-0 scale-95 overflow-hidden rounded-xl border bg-card opacity-60 shadow-sm" />
              )}
              <SwipeCard
                key={item.id}
                item={item}
                dragX={dragX}
                onDecide={decide}
              />
              {exiting.map((e) => (
                <ExitingCard
                  key={e.key}
                  item={e.item}
                  keep={e.keep}
                  from={e.from}
                  onGone={() =>
                    setExiting((all) => all.filter((a) => a.key !== e.key))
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
          <Button size="lg" onClick={() => finishTriage(list.id)}>
            {kept > 1 ? 'Start ranking' : 'Done'}
          </Button>
        </main>
      )}

      <footer className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0"
          onClick={() => undoSwipe(list.id)}
          disabled={triage.log.length === 0}
          aria-label="Undo"
        >
          <Undo2 />
        </Button>
        <Button
          size="lg"
          className="flex-1 bg-destructive text-destructive-foreground hover:bg-destructive/90"
          disabled={!item}
          onClick={() => decide(false)}
          aria-label="Not interested"
        >
          <X /> Not interested
        </Button>
        <Button
          size="lg"
          className="flex-1 bg-keep text-keep-foreground hover:bg-keep/90"
          disabled={!item}
          onClick={() => decide(true)}
          aria-label="Keep"
        >
          <Check /> Keep
        </Button>
        <SettingsSheet list={list} className="shrink-0" />
      </footer>
    </div>
  );
}

function SwipeCard({
  item,
  dragX,
  onDecide,
}: {
  item: Item;
  dragX: MotionValue<number>;
  onDecide: (keep: boolean, from: number) => void;
}) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-300, 300], [-12, 12]);
  const keepOpacity = useTransform(x, [20, DISTANCE], [0, 1]);
  const outOpacity = useTransform(x, [-DISTANCE, -20], [1, 0]);

  // Share the drag position with the page, for the background tint.
  useMotionValueEvent(x, 'change', (v) => dragX.set(v));
  useEffect(() => () => dragX.set(0), [dragX]);

  function onDragEnd(_: PointerEvent, info: PanInfo) {
    const { x: dx } = info.offset;
    const { x: v } = info.velocity;
    if (dx > DISTANCE || (dx > 40 && v > VELOCITY)) onDecide(true, x.get());
    else if (dx < -DISTANCE || (dx < -40 && v < -VELOCITY))
      onDecide(false, x.get());
  }

  return (
    <motion.div
      className="absolute inset-0 touch-none"
      style={{ x, rotate }}
      drag="x"
      dragSnapToOrigin
      dragElastic={0.9}
      dragConstraints={{ left: 0, right: 0 }}
      onDragEnd={onDragEnd}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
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
          <Thumb
            item={item}
            size="full"
            className="size-auto min-h-0 flex-1 rounded-none"
          />
          <div className="shrink-0 truncate p-3 text-lg font-medium">
            {item.label}
          </div>
        </>
      ) : (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-3xl font-semibold text-balance">
          {item.label}
        </div>
      )}
      {children}
    </div>
  );
}

/** The card that was just decided, flying off while the next one is live. */
function ExitingCard({
  item,
  keep,
  from,
  onGone,
}: Omit<Exiting, 'key'> & { onGone: () => void }) {
  const x = useMotionValue(from);
  const rotate = useTransform(x, [-300, 300], [-12, 12]);
  useEffect(() => {
    const controls = animate(x, keep ? 700 : -700, {
      duration: 0.22,
      ease: 'easeIn',
      onComplete: onGone,
    });
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <motion.div
      className="pointer-events-none absolute inset-0 z-10"
      style={{ x, rotate }}
    >
      <CardFace item={item} />
    </motion.div>
  );
}
