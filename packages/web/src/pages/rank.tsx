import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import {
  Check,
  ChevronLeft,
  Equal,
  Info,
  ListOrdered,
  PanelRightClose,
  PanelRightOpen,
  ThumbsDown,
  Undo2,
  X,
} from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useIsPresent,
  useReducedMotion,
  type Variants,
} from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LoadGate } from '@/components/load-gate';
import { CopiesPill } from '@/components/copies-pill';
import { RankedList, type Landed } from '@/components/ranked-list';
import { ToastSlot } from '@/components/toast-host';
import { SettingsSheet } from '@/components/settings-sheet';
import { FittedImage, hasImage } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  answer,
  isDone,
  progress,
  question,
  remaining,
  type Answer,
  type SortState,
} from 'shared';
import {
  cancelRankAgain,
  dismiss,
  getList,
  hasStarted,
  needsChoice,
  startRanking,
  setSort,
  showsSidebar,
  undo,
  useList,
  useListState,
  type Item,
} from '@/lib/lists';
import { ItemDetail, useItemDetail } from '@/components/item-detail';
import { markRankScreenLeft } from '@/lib/tap-guard';
import { ChoiceScreen } from '@/components/choice-screen';
import { PassScreen } from '@/components/pass-screen';
import { againText } from '@/lib/again';
import { FINISH_MS, startsFinish, type FinishView } from '@/lib/finish';
import { buzz } from '@/lib/haptics';
import { milestoneLabel } from '@/lib/milestones';
import { preload } from '@/lib/preload';
import { sideOf, transitionKind, type TransitionKind } from '@/lib/transition';
import { useMediaQuery } from '@/lib/use-media-query';
import { cn } from '@/lib/utils';
import { rankRoute } from '@/router';

/** Held upright on a phone: the two items stack, top and bottom. */
const STACKED = '(orientation: portrait) and (max-width: 767px)';
/** Phones, either way up: the sidebar becomes a button and a sheet. */
const COMPACT = '(max-width: 767px), (max-height: 500px)';

/** The two items the next question can be about, after either answer. */
function nextItems(sort: SortState): string[] {
  return (['current', 'opponent'] as const).flatMap((choice) => {
    const next = question(answer(sort, choice));
    return next ? [next.current, next.opponent] : [];
  });
}

export function RankPage() {
  const { listId } = rankRoute.useParams();
  const { list, status, retry } = useListState(listId);
  // A new list: the first visit places its items (Start ranking).
  const fresh = list ? !hasStarted(list) && list.items.length >= 2 : false;
  useEffect(() => {
    if (fresh) startRanking(listId);
  }, [fresh, listId]);
  // Leaving from any screen here (swipe pass and choice included) counts, so
  // the list page doesn't send a participant straight back in.
  useEffect(() => () => markRankScreenLeft(), []);
  if (!list) return <LoadGate status={status} retry={retry} />;
  if (!hasStarted(list) && list.items.length < 2)
    return <Navigate to="/lists/$listId" params={{ listId }} />;
  if (fresh) return null;
  if (list.triage)
    return needsChoice(list) ? (
      <ChoiceScreen list={list} />
    ) : (
      <PassScreen list={list} />
    );
  return <ComparePage listId={listId} />;
}

function ComparePage({ listId }: { listId: string }) {
  const list = useList(listId);
  // Set when an × is what changes the question, so the cards move to match.
  const [dismissKind, setDismissKind] = useState<TransitionKind | null>(null);
  const [pulse, setPulse] = useState(0);
  const stacked = useMediaQuery(STACKED);
  const compact = useMediaQuery(COMPACT);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const detail = useItemDetail();
  // Taps still landing as the results page appears must not act there.
  useEffect(() => () => markRankScreenLeft(), []);
  const [landed, setLanded] = useState<Landed | null>(null);
  const placedBefore = useRef<string[] | null>(null);
  // The milestone just reached: glows the bar and shows its label briefly.
  const [reached, setReached] = useState<{ at: number; key: number } | null>(
    null,
  );
  const firedBefore = useRef<number[] | null>(null);
  const reachedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const sort = list?.sort;
  const q = sort ? question(sort) : null;
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  // The "All ranked" moment: shown after the last item is placed, before the
  // results page. Undo during it cancels it.
  const [finishing, setFinishing] = useState(false);
  const [view, setView] = useState<FinishView | null>(null);
  if (list) {
    const now = { done: isDone(list.sort) || !q, again: !!list.again };
    if (view?.done !== now.done || view?.again !== now.again) {
      setView(now);
      if (startsFinish(view, now)) setFinishing(true);
      else if (finishing && !now.done) setFinishing(false);
    }
  }
  const toResults = useCallback(
    () => void navigate({ to: '/lists/$listId', params: { listId } }),
    [navigate, listId],
  );
  useEffect(() => {
    if (!finishing) return;
    buzz([30, 40, 30]);
    const timer = setTimeout(toResults, FINISH_MS);
    return () => clearTimeout(timer);
  }, [finishing, toResults]);
  // How the cards move to this question, worked out once per change.
  const [shown, setShown] = useState<{
    current: string;
    opponent: string;
    answered: number;
    kind: TransitionKind;
  } | null>(null);
  if (
    q &&
    sort &&
    (shown?.current !== q.current ||
      shown.opponent !== q.opponent ||
      shown.answered !== sort.answered)
  ) {
    const next = { current: q.current, answered: sort.answered };
    setShown({
      ...q,
      answered: sort.answered,
      kind: dismissKind ?? transitionKind(shown, next),
    });
    if (dismissKind) setDismissKind(null);
  }

  // No pull-to-refresh or rubber-banding on this screen.
  useEffect(() => {
    const html = document.documentElement;
    const before = [
      html.style.overscrollBehavior,
      document.body.style.overscrollBehavior,
    ];
    html.style.overscrollBehavior = 'none';
    document.body.style.overscrollBehavior = 'none';
    return () => {
      html.style.overscrollBehavior = before[0]!;
      document.body.style.overscrollBehavior = before[1]!;
    };
  }, []);

  // Flash where an item lands.
  const sorted = sort?.sorted;
  useEffect(() => {
    if (!sorted) return;
    const before = placedBefore.current;
    placedBefore.current = sorted;
    if (!before || sorted.length <= before.length) return;
    const known = new Set(before);
    const id = sorted.findLast((s) => !known.has(s));
    if (!id) return;
    const key = Date.now();
    setLanded({ id, index: sorted.indexOf(id), key });
    const timer = setTimeout(
      () => setLanded((l) => (l?.key === key ? null : l)),
      2500,
    );
    return () => clearTimeout(timer);
  }, [sorted]);

  // A milestone fires once per list, when it joins the list's fired set.
  const fired = list?.milestones;
  useEffect(() => {
    if (!fired) return;
    const before = firedBefore.current;
    firedBefore.current = fired;
    const added = before ? fired.filter((m) => !before.includes(m)) : [];
    if (!added.length) return;
    const key = Date.now();
    setReached({ at: Math.max(...added), key });
    clearTimeout(reachedTimer.current);
    reachedTimer.current = setTimeout(
      () => setReached((r) => (r?.key === key ? null : r)),
      1300,
    );
    buzz(25);
  }, [fired]);
  useEffect(() => () => clearTimeout(reachedTimer.current), []);

  // Warm the images for whichever question comes next.
  const items = list?.items;
  useEffect(() => {
    if (!sort || !items) return;
    const byId = new Map(items.map((item) => [item.id, item]));
    for (const id of nextItems(sort)) preload(byId.get(id));
  }, [sort, items]);

  // Answers apply at once, against the latest stored question, so several
  // quick taps or keys each land in order even before React re-renders.
  const choose = useCallback(
    (side: 0 | 1 | null) => {
      const latest = getList(listId);
      if (!latest) return;
      const next = question(latest.sort);
      if (!next) return;
      const choice: Answer =
        side === null
          ? 'tie'
          : side === sideOf(next.current)
            ? 'current'
            : 'opponent';
      setSort(latest.id, answer(latest.sort, choice));
    },
    [listId],
  );

  // Acts at once; the card's exit animation does the rest.
  const dismissItem = useCallback(
    (itemId: string, isCurrent: boolean) => {
      setDismissKind(isCurrent ? 'drop' : 'slide');
      dismiss(listId, itemId);
      setPulse((p) => p + 1);
    },
    [listId],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!list || e.metaKey || e.ctrlKey || e.altKey || detail.item) return;
      const target = e.target instanceof Element ? e.target : null;
      // Leave keys to the sidebar's drag handles, inputs and focused buttons.
      if (target?.closest('[aria-roledescription="sortable"], input, textarea'))
        return;
      if (e.key === ' ' && target?.closest('button, a')) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === '1')
        choose(0);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === '2')
        choose(1);
      else if (e.key === ' ' || e.key === '=') choose(null);
      else if (e.key === 'Backspace' || e.key === 'z') undo(list.id);
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [list, choose, detail.item]);

  if (!list) return <Navigate to="/" />;
  const done = isDone(list.sort) || !q;
  if (done && !finishing) {
    return <Navigate to="/lists/$listId" params={{ listId }} />;
  }

  const byId = new Map(list.items.map((item) => [item.id, item]));
  const currentSide = q ? sideOf(q.current) : 0;
  const ctx = { kind: shown?.kind ?? 'fade', compact };
  const total = list.sort.sorted.length + list.sort.pending.length;
  const showSidebar = showsSidebar(list);
  // No landing flash on phones: the progress bar and the sheet are enough.
  const sidebar = {
    listId,
    sort: list.sort,
    byId,
    landed: compact ? null : landed,
  };

  return (
    <div
      className="fixed inset-0 z-30 flex h-dvh flex-col overflow-hidden overscroll-none bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] select-none"
      onClick={
        finishing
          ? (e) => {
              if (!(e.target as Element).closest('button, a')) toResults();
            }
          : undefined
      }
    >
      <header className="flex shrink-0 flex-col gap-1.5 px-3 pt-2 pb-1.5">
        <div className="flex items-center justify-between gap-3 text-sm">
          <Link
            to="/lists/$listId"
            params={{ listId }}
            className="flex min-w-0 items-center gap-1 font-medium hover:underline"
          >
            <ChevronLeft className="size-4 shrink-0" />
            <span className="truncate">{list.name}</span>
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-muted-foreground tabular-nums">
              {list.sort.sorted.length} of {total} placed
            </span>
            {list.again && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => cancelRankAgain(list.id)}
              >
                Cancel
              </Button>
            )}
            {showSidebar && !compact && (
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                onClick={() => setSidebarOpen((o) => !o)}
                aria-label={
                  sidebarOpen ? 'Hide ranked list' : 'Show ranked list'
                }
                aria-expanded={sidebarOpen}
              >
                {sidebarOpen ? <PanelRightClose /> : <PanelRightOpen />}
              </Button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            {list.again ? (
              <div
                aria-live="polite"
                data-testid="again-text"
                className="truncate py-0.5 text-sm text-muted-foreground"
              >
                {againText(
                  list.again.ids
                    .filter((i) => !list.notInterested.includes(i))
                    .map((i) => byId.get(i)?.label ?? ''),
                  remaining(list.sort),
                )}
              </div>
            ) : (
              <Progress
                value={progress(list.sort)}
                glow={finishing ? 1 : (reached?.key ?? 0)}
              />
            )}
            <AnimatePresence>
              {reached && (
                <motion.span
                  key={reached.key}
                  aria-live="polite"
                  className="pointer-events-none absolute right-0 bottom-full mb-1 origin-bottom-right rounded bg-background/90 px-2 text-sm font-semibold text-primary"
                  initial={{ opacity: 0, scale: reduced ? 1 : 0.7 }}
                  animate={
                    reduced
                      ? { opacity: [0, 1, 1, 0] }
                      : { opacity: [0, 1, 1, 0], scale: [0.7, 1.25, 1, 1] }
                  }
                  transition={{
                    duration: 1.2,
                    times: [0, 0.2, 0.75, 1],
                    ease: 'easeOut',
                  }}
                >
                  {milestoneLabel(reached.at)}
                </motion.span>
              )}
            </AnimatePresence>
          </div>
          {showSidebar && compact && (
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 tabular-nums"
              onClick={() => setSheetOpen(true)}
              aria-label={`Show ranked list, ${list.sort.sorted.length} ranked`}
            >
              <ListOrdered /> {list.sort.sorted.length} ranked
            </Button>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <main
          className={cn(
            'relative grid min-h-0 min-w-0 flex-1 gap-2 p-2',
            stacked ? 'grid-rows-2' : 'grid-cols-2',
          )}
        >
          {([0, 1] as const).map((side) => {
            const isCurrent = side === currentSide;
            const id = q ? (isCurrent ? q.current : q.opponent) : null;
            return (
              <div key={side} className="relative h-full min-h-0 min-w-0">
                <AnimatePresence initial={false} custom={ctx}>
                  {id && (
                    <Card
                      key={`${isCurrent ? 'c' : 'o'}:${id}`}
                      role={isCurrent ? 'current' : 'opponent'}
                      ctx={ctx}
                    >
                      <Choice
                        item={byId.get(id)!}
                        keyHint={stacked ? null : side === 0 ? '←' : '→'}
                        onClick={() => choose(side)}
                        onDismiss={() => dismissItem(id, isCurrent)}
                        onInfo={() => detail.open(byId.get(id)!)}
                      />
                    </Card>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
          {finishing && <FinishMoment reduced={!!reduced} />}
        </main>

        {showSidebar && !compact && (
          <AnimatePresence initial={false}>
            {sidebarOpen && (
              <motion.aside
                key="sidebar"
                className="flex shrink-0 overflow-hidden border-l"
                initial={{ width: 0 }}
                animate={{ width: 288 }}
                exit={{ width: 0 }}
                transition={{ type: 'spring', stiffness: 400, damping: 40 }}
              >
                <div className="flex w-72 shrink-0 flex-col">
                  <RankedList {...sidebar} />
                </div>
              </motion.aside>
            )}
          </AnimatePresence>
        )}
      </div>

      <ToastSlot />

      <footer className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        <motion.span
          key={pulse}
          animate={pulse > 0 ? { scale: [1, 1.35, 1] } : undefined}
          transition={{ duration: 0.4 }}
          className="inline-flex"
        >
          <Button
            variant="ghost"
            size="icon"
            onClick={() => undo(list.id)}
            disabled={list.history.length === 0 && !list.again}
            aria-label="Undo"
          >
            <Undo2 />
          </Button>
        </motion.span>
        <Button
          variant="outline"
          size="lg"
          className="min-h-12 w-1/2 min-w-40"
          onClick={() => choose(null)}
        >
          <Equal /> Can’t decide
        </Button>
        <SettingsSheet list={list} className="size-12" />
      </footer>

      <ItemDetail item={detail.item} onClose={detail.close} />

      <AnimatePresence>
        {sheetOpen && showSidebar && compact && (
          <>
            <motion.div
              key="backdrop"
              className="absolute inset-0 z-40 bg-black/40"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSheetOpen(false)}
            />
            <motion.section
              key="sheet"
              role="dialog"
              aria-label="Ranked so far"
              className="absolute inset-x-0 bottom-0 z-50 flex h-[75dvh] flex-col rounded-t-2xl border-t bg-card pb-[env(safe-area-inset-bottom)] shadow-xl"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 400, damping: 40 }}
            >
              <div className="flex items-center justify-between px-1 pt-1">
                <span className="size-9" />
                <span className="h-1 w-10 rounded-full bg-muted-foreground/30" />
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  onClick={() => setSheetOpen(false)}
                  aria-label="Close ranked list"
                >
                  <X />
                </Button>
              </div>
              <RankedList {...sidebar} />
            </motion.section>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

interface MoveCtx {
  kind: TransitionKind;
  compact: boolean;
}

const OFFSET = 40;
const EASE_OUT = [0.2, 0.7, 0.2, 1] as const;

/**
 * Opponent: slides out left and the new one in from the right (the other way
 * for undo). Current: stays mounted through its run; when it is placed it
 * shrinks toward the ranked list, and a new one fades in.
 */
const variants: Variants = {
  enter: ({ kind }: MoveCtx) => ({
    opacity: 0,
    x: kind === 'slide' ? OFFSET : kind === 'slide-back' ? -OFFSET : 0,
  }),
  show: ({ kind }: MoveCtx) => ({
    opacity: 1,
    x: 0,
    transition: {
      duration: kind === 'slide' || kind === 'slide-back' ? 0.17 : 0.15,
      ease: EASE_OUT,
    },
  }),
  exitOpponent: ({ kind }: MoveCtx) =>
    kind === 'slide'
      ? {
          opacity: 0,
          x: -OFFSET,
          transition: { duration: 0.16, ease: EASE_OUT },
        }
      : kind === 'slide-back'
        ? {
            opacity: 0,
            x: OFFSET,
            transition: { duration: 0.16, ease: EASE_OUT },
          }
        : { opacity: 0, transition: { duration: 0.12 } },
  exitCurrent: ({ kind, compact }: MoveCtx) =>
    kind === 'placed'
      ? {
          opacity: 0,
          scale: 0.3,
          x: compact ? 0 : 60,
          y: compact ? -80 : 0,
          originX: 1,
          originY: compact ? 0 : 0.5,
          transition: { duration: 0.2, ease: 'easeIn' },
        }
      : kind === 'drop'
        ? { opacity: 0, scale: 0.9, transition: { duration: 0.12 } }
        : { opacity: 0, transition: { duration: 0.12 } },
};

function Card({
  role,
  ctx,
  children,
}: {
  role: 'current' | 'opponent';
  ctx: MoveCtx;
  children: React.ReactNode;
}) {
  // A card on its way out must not catch taps meant for the new one.
  const present = useIsPresent();
  return (
    <motion.div
      data-card={role}
      className="absolute inset-0 will-change-transform"
      style={{ pointerEvents: present ? 'auto' : 'none' }}
      custom={ctx}
      variants={variants}
      initial="enter"
      animate="show"
      exit={role === 'current' ? 'exitCurrent' : 'exitOpponent'}
      whileTap={{ scale: 0.97 }}
    >
      {children}
    </motion.div>
  );
}

function Choice({
  item,
  keyHint,
  onClick,
  onDismiss,
  onInfo,
}: {
  item: Item;
  keyHint: string | null;
  onClick: () => void;
  onDismiss: () => void;
  onInfo: () => void;
}) {
  return (
    <div className="relative h-full w-full">
      <button
        type="button"
        onClick={onClick}
        className="group relative flex h-full w-full cursor-pointer flex-col items-stretch overflow-hidden rounded-xl border bg-card text-left shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {hasImage(item) ? (
          <>
            <FittedImage item={item} className="min-h-0 flex-1" />
            <div className="flex shrink-0 items-center gap-2 p-3 pr-12 font-medium">
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              <CopiesPill copies={item.copies} />
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-1 items-center justify-center p-6 text-center text-2xl font-semibold text-balance wrap-anywhere">
              {item.label}
            </div>
            <CopiesPill
              copies={item.copies}
              className="absolute bottom-3 left-3"
            />
          </>
        )}
      </button>
      {keyHint && (
        <span className="pointer-events-none absolute top-2 left-2 hidden rounded bg-muted px-1.5 text-xs text-muted-foreground sm:block">
          {keyHint}
        </span>
      )}
      <button
        type="button"
        aria-label={`Not interested in ${item.label}`}
        title="Not interested"
        onClick={(e) => {
          e.stopPropagation();
          onDismiss();
        }}
        onKeyDown={(e) => e.stopPropagation()}
        className="absolute top-1 right-1 flex size-10 cursor-pointer items-center justify-center rounded-full bg-background/70 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <ThumbsDown className="size-4" />
      </button>
      <button
        type="button"
        aria-label={`Details for ${item.label}`}
        title="Details"
        onClick={(e) => {
          e.stopPropagation();
          onInfo();
        }}
        onKeyDown={(e) => e.stopPropagation()}
        className="absolute right-1 bottom-1 flex size-10 cursor-pointer items-center justify-center rounded-full bg-background/70 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <Info className="size-4" />
      </button>
    </div>
  );
}

function FinishMoment({ reduced }: { reduced: boolean }) {
  return (
    <motion.div
      role="status"
      data-testid="finish-moment"
      className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 text-primary"
      initial={reduced ? false : { opacity: 0, scale: 0.6 }}
      animate={reduced ? undefined : { opacity: 1, scale: [0.6, 1.2, 1] }}
      transition={{ duration: 0.45, ease: 'easeOut', delay: 0.15 }}
    >
      <span className="flex size-20 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_0_24px_6px_var(--primary)]">
        <Check className="size-10" strokeWidth={3} />
      </span>
      <span className="text-2xl font-semibold">All ranked</span>
    </motion.div>
  );
}
