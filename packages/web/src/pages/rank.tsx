import { Link, Navigate } from '@tanstack/react-router';
import {
  ChevronLeft,
  Equal,
  Info,
  ListOrdered,
  PanelRightClose,
  PanelRightOpen,
  Undo2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CopiesPill } from '@/components/copies-pill';
import { RankedList, type Landed } from '@/components/ranked-list';
import { SettingsSheet } from '@/components/settings-sheet';
import { FittedImage, hasImage } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  answer,
  isDone,
  progress,
  question,
  type Answer,
  type SortState,
} from '@/lib/insertion';
import {
  dismiss,
  needsChoice,
  setSort,
  undo,
  useList,
  type Item,
} from '@/lib/lists';
import { ItemDetail, useItemDetail } from '@/components/item-detail';
import { ChoiceScreen } from '@/components/choice-screen';
import { PassScreen } from '@/components/pass-screen';
import { preload } from '@/lib/preload';
import { useMediaQuery } from '@/lib/use-media-query';
import { cn } from '@/lib/utils';
import { rankRoute } from '@/router';

/** Which side the item being placed goes on, mixed up so neither side is favoured. */
function currentFirst(current: string, opponent: string) {
  let hash = 0;
  for (const c of current + opponent) hash = (hash * 31 + c.charCodeAt(0)) | 0;
  return (hash & 1) === 0;
}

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
  const list = useList(listId);
  if (list?.triage)
    return needsChoice(list) ? (
      <ChoiceScreen list={list} />
    ) : (
      <PassScreen list={list} />
    );
  return <ComparePage listId={listId} />;
}

function ComparePage({ listId }: { listId: string }) {
  const list = useList(listId);
  const [picked, setPicked] = useState<number | null>(null);
  // The side whose item is being marked not interested, while its card fades.
  const [dismissing, setDismissing] = useState<number | null>(null);
  const [pulse, setPulse] = useState(0);
  const stacked = useMediaQuery(STACKED);
  const compact = useMediaQuery(COMPACT);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const detail = useItemDetail();
  const [landed, setLanded] = useState<Landed | null>(null);
  const placedBefore = useRef<string[] | null>(null);

  const sort = list?.sort;
  const q = sort ? question(sort) : null;
  const flip = q ? !currentFirst(q.current, q.opponent) : false;
  const sides: Answer[] = flip
    ? ['opponent', 'current']
    : ['current', 'opponent'];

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

  // Warm the images for whichever question comes next.
  const items = list?.items;
  useEffect(() => {
    if (!sort || !items) return;
    const byId = new Map(items.map((item) => [item.id, item]));
    for (const id of nextItems(sort)) preload(byId.get(id));
  }, [sort, items]);

  const choose = useCallback(
    (choice: Answer, side: number | null) => {
      if (!list || picked !== null || dismissing !== null) return;
      setPicked(side ?? -1);
      setTimeout(() => {
        setSort(list.id, answer(list.sort, choice));
        setPicked(null);
      }, 160);
    },
    [list, picked, dismissing],
  );

  const dismissSide = useCallback(
    (itemId: string, side: number) => {
      if (!list || picked !== null || dismissing !== null) return;
      setDismissing(side);
      setTimeout(() => {
        dismiss(list.id, itemId);
        setDismissing(null);
        setPulse((p) => p + 1);
      }, 140);
    },
    [list, picked, dismissing],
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
        choose(sides[0]!, 0);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === '2')
        choose(sides[1]!, 1);
      else if (e.key === ' ' || e.key === '=') choose('tie', null);
      else if (e.key === 'Backspace' || e.key === 'z') undo(list.id);
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [list, choose, sides, detail.item]);

  if (!list) return <Navigate to="/" />;
  if (isDone(list.sort) || !q) {
    return <Navigate to="/lists/$listId" params={{ listId }} />;
  }

  const byId = new Map(list.items.map((item) => [item.id, item]));
  const pair = flip ? [q.opponent, q.current] : [q.current, q.opponent];
  const total = list.sort.sorted.length + list.sort.pending.length;
  const showSidebar = list.settings.sidebar;
  // No landing flash on phones: the progress bar and the sheet are enough.
  const sidebar = {
    listId,
    sort: list.sort,
    byId,
    landed: compact ? null : landed,
  };

  return (
    <div className="fixed inset-0 z-30 flex h-dvh flex-col overflow-hidden overscroll-none bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] select-none">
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
          <Progress value={progress(list.sort)} className="flex-1" />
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
            'grid min-h-0 min-w-0 flex-1 gap-2 p-2',
            stacked ? 'grid-rows-2' : 'grid-cols-2',
          )}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {pair.map((id, side) => (
              <motion.div
                key={`${q.current}:${q.opponent}:${list.sort.answered}:${side}`}
                className="h-full min-h-0 min-w-0 will-change-transform"
                initial={{ opacity: 0, y: 12 }}
                animate={
                  dismissing === side
                    ? { opacity: 0, y: 0, scale: 0.85 }
                    : {
                        opacity: picked !== null && picked !== side ? 0.4 : 1,
                        y: 0,
                        scale: picked === side ? 1.02 : 1,
                      }
                }
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={{ type: 'spring', stiffness: 400, damping: 30 }}
              >
                <Choice
                  item={byId.get(id)!}
                  keyHint={stacked ? null : side === 0 ? '←' : '→'}
                  onClick={() => choose(sides[side]!, side)}
                  onDismiss={() => dismissSide(id, side)}
                  onInfo={() => detail.open(byId.get(id)!)}
                />
              </motion.div>
            ))}
          </AnimatePresence>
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
            disabled={list.history.length === 0}
            aria-label="Undo"
          >
            <Undo2 />
          </Button>
        </motion.span>
        <Button
          variant="outline"
          size="lg"
          className="min-h-12 w-1/2 min-w-40"
          onClick={() => choose('tie', null)}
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
        className="group relative flex h-full w-full cursor-pointer flex-col overflow-hidden rounded-xl border bg-card text-left shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
            <div className="flex flex-1 items-center justify-center p-6 text-center text-2xl font-semibold text-balance">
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
        <X className="size-4" />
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
