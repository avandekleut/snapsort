import { CopiesPill } from '@/components/copies-pill';
import {
  DragHint,
  GripCue,
  hintMoved,
  rankNumberClass,
  rowClass,
  useDragRanks,
  useRowSensors,
  useSortableRow,
} from '@/components/sortable-row';
import { closestCenter, DndContext } from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { Link, useNavigate } from '@tanstack/react-router';
import { Check, ChevronRight, ListRestart } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ItemDetail, useItemDetail } from '@/components/item-detail';
import { ItemActions } from '@/components/item-actions';
import { Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { LeaveListButton } from '@/components/leave-list';
import { StartOverLink } from '@/components/settings-sheet';
import { KeepListsCard } from '@/components/keep-lists-card';
import { MemberDonePrompt } from '@/components/member-done-prompt';
import { MyResultsCard } from '@/components/my-results';
import { useMyResults } from '@/lib/results';
import { estimateQuestions, isDone, move, progress } from 'shared';
import {
  cancelRankAgain,
  dismiss,
  getList,
  hasStarted,
  orderYourself,
  placeUnplaced,
  restoreSnapshot,
  restoreItem,
  setSort,
  unplacedIds,
  startRankAgain,
  undo,
  type Item,
  type List,
} from '@/lib/lists';
import {
  DRAG_RELEASE_MS,
  rankScreenLeftWithin,
  resultsTapBlocked,
  tapBlocked,
} from '@/lib/tap-guard';
import { showToast } from '@/lib/toast';
import { autoEnters, LEFT_RANK_MS } from '@/lib/auto-enter';
import { cn } from '@/lib/utils';

/**
 * The Ranking tab: where this person is with the list (a card to start or
 * continue), then their ranking so far, or the full results once done.
 */
export function RankingTab({
  list,
  isOwner,
}: {
  list: List;
  isOwner: boolean;
}) {
  const listId = list.id;
  const navigate = useNavigate();
  const [showOut, setShowOut] = useState(false);

  const sensors = useRowSensors({ enterOpens: true });
  const dragEnded = useRef<number | null>(null);
  const opener = useRef<Element | null>(null);
  const detail = useItemDetail();
  const [selecting, setSelecting] = useState(false);
  // In the order they were ticked.
  const [selected, setSelected] = useState<string[]>([]);
  // Rows a finished "rank again" run just placed get a brief highlight.
  const [flash, setFlash] = useState<string[]>(list.lastAgain?.ids ?? []);
  useEffect(() => {
    if (flash.length === 0) return;
    document
      .querySelector(`[data-item="${flash[0]}"]`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const timer = setTimeout(() => setFlash([]), 2500);
    return () => clearTimeout(timer);
  }, [flash]);

  // A finished "rank again" run, shown once as an Undo toast.
  const againIds = list.lastAgain?.ids;
  const againDone = isDone(list.sort);
  useEffect(() => {
    if (!againIds || !againDone) return;
    const names = againIds.map(
      (id) => list.items.find((i) => i.id === id)?.label ?? 'item',
    );
    showToast({
      message:
        names.length === 1
          ? `Ranked ${names[0]} again`
          : `Ranked ${names.length} items again`,
      undo: () => undo(list.id),
    });
    // once per run, not on each render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [againIds, againDone]);

  const drag = useDragRanks(
    list.sort.sorted,
    (id, index) => {
      setSort(list.id, move(list.sort, id, index));
      hintMoved();
    },
    {
      onDragEnd: () => (dragEnded.current = performance.now()),
      onDragCancel: () => (dragEnded.current = performance.now()),
    },
  );

  const started = hasStarted(list);
  const unplaced = unplacedIds(list);
  const done = isDone(list.sort) && !list.triage;
  // Participants hear about the draft here; what they got is marked in the list.
  // The owner too, when they rank: they always see their own items.
  const myResultsQuery = useMyResults(
    list.id,
    !isOwner || list.settings.ownerRanks,
  );
  const myResults = myResultsQuery.data;
  // Whether we know yet if results are shared (so the auto-enter can wait).
  const resultsKnown =
    isOwner ||
    !myResultsQuery.isPending ||
    myResultsQuery.fetchStatus === 'idle';
  const received = new Set(
    myResults?.shared ? myResults.mine.map((m) => m.itemId) : [],
  );
  // Participants part way through go straight back into the comparisons.
  // Checked in the effect, not during render: the ranking screen marks that
  // it left only as it unmounts, after this page has rendered.
  const checkedEnter = useRef(false);
  useEffect(() => {
    if (checkedEnter.current || !resultsKnown) return;
    checkedEnter.current = true;
    const enter = autoEnters({
      isOwner,
      started,
      done,
      again: !!list.again,
      justLeftRank: rankScreenLeftWithin(LEFT_RANK_MS),
      resultsShared: !!myResults?.shared,
    });
    if (enter)
      void navigate({
        to: '/lists/$listId/rank',
        params: { listId },
        replace: true,
      });
    // once, as soon as we know whether results are shared
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultsKnown]);
  const byId = new Map(list.items.map((item) => [item.id, item]));
  const ranked = list.sort.sorted.map((id) => byId.get(id)!).filter(Boolean);
  const thrownOut = list.notInterested
    .map((id) => byId.get(id)!)
    .filter(Boolean);
  const total = list.sort.sorted.length + list.sort.pending.length;
  // The open sheet's item, read fresh so a new image shows at once.
  const sheetItem = detail.item ? (byId.get(detail.item.id) ?? null) : null;
  const sheetRanked = sheetItem
    ? !list.notInterested.includes(sheetItem.id)
    : false;
  const rankOf = sheetItem ? list.sort.sorted.indexOf(sheetItem.id) + 1 : 0;

  const moveTo = (id: string, index: number) => {
    setSort(list.id, move(list.sort, id, index));
    hintMoved();
  };

  /** A row was tapped or Entered: open its sheet, unless a drag just ended. */
  function open(item: Item) {
    if (tapBlocked(performance.now(), dragEnded.current, DRAG_RELEASE_MS))
      return;
    opener.current = document.activeElement;
    detail.open(item);
  }

  function closeSheet() {
    detail.close();
    const el = opener.current;
    opener.current = null;
    if (el instanceof HTMLElement) setTimeout(() => el.focus(), 0);
  }

  function rankAgain(ids: string[]) {
    if (!startRankAgain(list!.id, ids)) return;
    setSelecting(false);
    setSelected([]);
    void navigate({ to: '/lists/$listId/rank', params: { listId } });
  }

  /** Skip the comparisons: the list's own order becomes the ranking. */
  async function orderThemselves() {
    const before = await orderYourself(list.id);
    if (!before) return;
    showToast({
      message: 'Ordered in list order',
      undo: () => restoreSnapshot(before),
    });
  }

  function toggle(id: string) {
    setSelected((s) =>
      s.includes(id) ? s.filter((x) => x !== id) : [...s, id],
    );
  }

  const empty = list.items.length < 2;
  const percent = Math.round(progress(list.sort) * 100);
  // Something is waiting on this person: start, continue or place new items.
  const toDo =
    !!list.triage || (started ? !done || unplaced.length > 0 : !empty);
  // Below the card that asks for it, and on top when nothing does.
  const resultsCard = (!isOwner ||
    (list.settings.ownerRanks && myResults?.shared)) && (
    <MyResultsCard
      list={list}
      results={myResults}
      finished={started && done && unplaced.length === 0}
    />
  );

  return (
    <div
      className="flex flex-col gap-5"
      // Right after the ranking screen hands over, extra taps from the last
      // answers must not open sheets or start things.
      onClickCapture={(e) => {
        if (!resultsTapBlocked()) return;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      {!toDo && resultsCard}

      {!started &&
        (empty ? (
          <div className="flex flex-col gap-3 rounded-lg border bg-accent p-4">
            <span className="text-sm">
              {isOwner
                ? 'Add at least two items to start ranking.'
                : 'Nothing to rank yet.'}
            </span>
            {isOwner && (
              <div className="flex justify-center sm:justify-end">
                <Link
                  to="/lists/$listId/items"
                  params={{ listId }}
                  className="w-full sm:w-auto"
                >
                  <Button size="lg" className="w-full sm:w-auto">
                    Go to Items
                  </Button>
                </Link>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3 rounded-lg border bg-accent p-4">
            <span className="text-sm">
              Not started · about {estimateQuestions(list.items.length)}{' '}
              comparisons
            </span>
            <div className="flex justify-center sm:justify-end">
              <Link
                to="/lists/$listId/rank"
                params={{ listId }}
                className="w-full sm:w-auto"
              >
                <Button size="lg" className="w-full sm:w-auto">
                  Start ranking
                </Button>
              </Link>
            </div>
            {list.settings.dragToOrder && (
              <button
                type="button"
                className="cursor-pointer self-center sm:self-end text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
                onClick={() => void orderThemselves()}
              >
                or order them yourself
              </button>
            )}
          </div>
        ))}

      {list.triage && (
        <div className="flex flex-col gap-3 rounded-lg border bg-accent p-4">
          <span className="text-sm">
            {list.triage.queue.length > 0
              ? `${list.triage.queue.length} items still to swipe through`
              : 'Swiping done, ready to rank'}
          </span>
          <div className="flex justify-end">
            <Link to="/lists/$listId/rank" params={{ listId }}>
              <Button size="lg">Continue</Button>
            </Link>
          </div>
        </div>
      )}

      {started && !done && !list.triage && (
        <div className="flex flex-col gap-3 rounded-lg border bg-accent p-4">
          <div className="flex flex-col gap-2">
            <span className="text-sm">
              {list.again
                ? `Ranking ${list.again.ids.length === 1 ? 'one item' : `${list.again.ids.length} items`} again`
                : `${percent}% ranked · ${list.sort.sorted.length} of ${total} placed`}
            </span>
            {!list.again && <Progress value={progress(list.sort)} />}
          </div>
          <div className="flex items-center justify-end gap-2">
            {list.again && (
              <Button variant="ghost" onClick={() => cancelRankAgain(list.id)}>
                Cancel
              </Button>
            )}
            <Link to="/lists/$listId/rank" params={{ listId }}>
              <Button size="lg">Continue</Button>
            </Link>
          </div>
        </div>
      )}

      {started && unplaced.length > 0 && !list.triage && !list.again && (
        <div className="flex flex-col gap-3 rounded-lg border bg-accent p-4">
          <span className="text-sm">
            {unplaced.length === 1
              ? '1 new item to place'
              : `${unplaced.length} new items to place`}
          </span>
          <UnplacedPreview
            items={unplaced.map((id) => byId.get(id)).filter((i) => !!i)}
          />
          <div className="flex justify-end">
            <Button
              size="lg"
              onClick={() => {
                placeUnplaced(list.id);
                void navigate({
                  to: '/lists/$listId/rank',
                  params: { listId },
                });
              }}
            >
              Place {unplaced.length === 1 ? 'it' : 'them'}
            </Button>
          </div>
        </div>
      )}

      {toDo && resultsCard}

      {started && !isOwner && done && unplaced.length === 0 && (
        <MemberDonePrompt listId={list.id} />
      )}

      {done && ranked.length > 0 && (
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">
            {ranked.length} ranked
          </h2>
          <Button
            variant={selecting ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => {
              setSelecting((x) => !x);
              setSelected([]);
            }}
          >
            {selecting ? 'Done' : 'Select'}
          </Button>
        </div>
      )}

      <DragHint shown={done && ranked.length > 1} />

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        {...drag.handlers}
      >
        <SortableContext
          items={list.sort.sorted}
          strategy={verticalListSortingStrategy}
        >
          <ol className="flex flex-col gap-1.5">
            {ranked.map((item, index) => (
              <Row
                key={item.id}
                item={item}
                index={index}
                shown={drag.rank(index)}
                editable={done && !selecting}
                selecting={selecting}
                checked={selected.includes(item.id)}
                onToggle={() => toggle(item.id)}
                flash={flash.includes(item.id)}
                received={received.has(item.id)}
                onOpen={() => open(item)}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>

      {thrownOut.length > 0 && (
        <section className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setShowOut((o) => !o)}
            aria-expanded={showOut}
            className="flex cursor-pointer items-center gap-1 self-start text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ChevronRight
              className={cn(
                'size-4 transition-transform',
                showOut && 'rotate-90',
              )}
            />
            Not interested ({thrownOut.length})
          </button>
          {showOut && (
            <ul className="flex flex-col gap-1.5">
              {thrownOut.map((item) => (
                <li
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${item.label}, not interested, open`}
                  onClick={() => open(item)}
                  onKeyDown={(e) => openOnKey(e, () => open(item), true)}
                  className="flex cursor-pointer items-center gap-3 rounded-lg border bg-card p-2 text-muted-foreground hover:bg-muted/50"
                >
                  <Thumb item={item} className="size-10" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  <CopiesPill copies={item.copies} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {selecting && (
        <div className="sticky bottom-3 z-20 flex items-center justify-between gap-2 rounded-lg border bg-card p-2 pl-4 shadow-lg">
          <span className="text-sm text-muted-foreground">
            {selected.length} selected
          </span>
          <Button
            disabled={selected.length === 0}
            onClick={() => rankAgain(selected)}
          >
            <ListRestart /> Rank {selected.length || ''} again
          </Button>
        </div>
      )}

      {isOwner && done && unplaced.length === 0 && <KeepListsCard />}

      {started && <StartOverLink list={list} />}
      {!isOwner && <LeaveListButton list={list} variant="link" />}

      <ItemDetail
        sheet
        item={sheetItem}
        onClose={closeSheet}
        actions={
          sheetItem && (
            <ItemActions
              rank={rankOf}
              count={ranked.length}
              onRankAgain={
                sheetRanked && done
                  ? () => {
                      detail.hide();
                      rankAgain([sheetItem.id]);
                    }
                  : undefined
              }
              onMove={
                sheetRanked && done
                  ? (to) => {
                      moveTo(sheetItem.id, to);
                      closeSheet();
                    }
                  : undefined
              }
              onOut={
                sheetRanked
                  ? () => {
                      const { id: itemId, label } = sheetItem;
                      dismiss(list.id, itemId);
                      showToast({
                        message: `Moved ${label} to Not interested`,
                        undo: () => {
                          const now = getList(list.id);
                          if (now?.history.at(-1)?.removed === itemId)
                            undo(list.id);
                        },
                      });
                      closeSheet();
                    }
                  : undefined
              }
              onBack={
                sheetRanked
                  ? undefined
                  : () => {
                      detail.hide();
                      restoreItem(list.id, sheetItem.id);
                      if (!list.triage)
                        void navigate({
                          to: '/lists/$listId/rank',
                          params: { listId },
                        });
                    }
              }
              keepLabel={list.triage !== null}
            />
          )
        }
      />
    </div>
  );
}

/** Enter opens (space too, on rows that aren't draggable), unless the tap guard is up. */
function openOnKey(e: KeyboardEvent, open: () => void, space = false) {
  if (e.target !== e.currentTarget) return;
  if (e.key !== 'Enter' && !(space && e.key === ' ')) return;
  e.preventDefault();
  if (!resultsTapBlocked()) open();
}

function Row({
  item,
  index,
  shown,
  editable,
  selecting,
  checked,
  onToggle,
  flash,
  received,
  onOpen,
}: {
  item: Item;
  index: number;
  shown: number;
  editable: boolean;
  selecting: boolean;
  checked: boolean;
  onToggle: () => void;
  flash: boolean;
  /** The draft gave this item to the person. */
  received: boolean;
  onOpen: () => void;
}) {
  const { isDragging, rowProps } = useSortableRow(item.id, !editable);
  const { onKeyDown: dragKey, ...rest } = rowProps as typeof rowProps & {
    onKeyDown?: (e: KeyboardEvent) => void;
  };

  return (
    <li
      {...rest}
      // Rows that can't be dragged (select mode, mid-ranking) get the button
      // role and tab stop dnd-kit would otherwise add.
      {...(!editable && !selecting ? { role: 'button', tabIndex: 0 } : {})}
      aria-label={
        selecting
          ? undefined
          : `${index + 1}. ${item.label}${received ? ', you got this' : ''}, open`
      }
      data-item={item.id}
      onClick={selecting ? onToggle : onOpen}
      onKeyDown={(e) => {
        dragKey?.(e);
        if (selecting || isDragging) return;
        openOnKey(e, onOpen, !editable);
      }}
      className={cn(
        'group relative flex items-center gap-3 rounded-lg border bg-card p-2 pr-3 transition-shadow duration-700',
        rowClass(editable, isDragging),
        !isDragging && 'cursor-pointer',
        checked && 'border-primary bg-primary/10',
        flash && 'ring-2 ring-primary',
      )}
    >
      {selecting && (
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          onClick={(e) => e.stopPropagation()}
          aria-label={`Select ${item.label}`}
          className="ml-1 size-5 shrink-0 cursor-pointer accent-primary"
        />
      )}
      <span
        data-rank
        className={cn(
          'w-8 shrink-0 text-center text-sm font-semibold text-muted-foreground tabular-nums',
          rankNumberClass(isDragging),
        )}
      >
        {shown + 1}
      </span>
      <Thumb item={item} className="size-10 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      <CopiesPill copies={item.copies} />
      {received && (
        <Check
          aria-hidden
          className="size-5 shrink-0 text-primary"
          strokeWidth={3}
        />
      )}
      {editable && <GripCue />}
    </li>
  );
}

/** What is waiting to be placed: up to three pictures and names, then a count. */
function UnplacedPreview({ items }: { items: Item[] }) {
  const shown = items.slice(0, 3);
  const rest = items.length - shown.length;
  const names = shown.map((i) => i.label);
  const text =
    rest > 0 || names.length < 2
      ? names.join(', ')
      : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return (
    <div className="flex min-w-0 items-center gap-3 text-sm text-muted-foreground">
      <div className="flex shrink-0 -space-x-2">
        {shown.map((item) => (
          <Thumb
            key={item.id}
            item={item}
            className="size-8 ring-2 ring-accent"
          />
        ))}
      </div>
      <span className="min-w-0 truncate">{text}</span>
      {rest > 0 && <span className="shrink-0">+{rest} more</span>}
    </div>
  );
}
