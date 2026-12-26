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
import { ChevronRight, ListRestart, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ItemDetail, useItemDetail } from '@/components/item-detail';
import { ItemActions } from '@/components/item-actions';
import { ItemEntry } from '@/components/item-entry';
import { SettingsSheet } from '@/components/settings-sheet';
import { hasImage, Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { LoadGate } from '@/components/load-gate';
import { isImageFile, prepareImage } from '@/lib/images';
import { isDone, move, progress } from 'shared';
import {
  addToList,
  cancelRankAgain,
  dismiss,
  getList,
  removeFromList,
  restoreItem,
  restoreSnapshot,
  setItemImage,
  setSort,
  startRankAgain,
  undo,
  useListState,
  finishRemove,
  type Item,
  type NewItem,
} from '@/lib/lists';
import {
  DRAG_RELEASE_MS,
  resultsTapBlocked,
  tapBlocked,
} from '@/lib/tap-guard';
import { messageOf } from '@/lib/api';
import { showError, showToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { listRoute } from '@/router';

export function ResultsPage() {
  const { listId } = listRoute.useParams();
  const { list, status, retry } = useListState(listId);
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [addingNow, setAddingNow] = useState(false);
  const [showOut, setShowOut] = useState(false);
  const [newItems, setNewItems] = useState<NewItem[]>([]);

  const sensors = useRowSensors({ enterOpens: true });
  const dragEnded = useRef<number | null>(null);
  const opener = useRef<Element | null>(null);
  const detail = useItemDetail();
  const [selecting, setSelecting] = useState(false);
  // In the order they were ticked.
  const [selected, setSelected] = useState<string[]>([]);
  // Rows a finished "rank again" run just placed get a brief highlight.
  const [flash, setFlash] = useState<string[]>(list?.lastAgain?.ids ?? []);
  useEffect(() => {
    if (flash.length === 0) return;
    document
      .querySelector(`[data-item="${flash[0]}"]`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const timer = setTimeout(() => setFlash([]), 2500);
    return () => clearTimeout(timer);
  }, [flash]);

  // A finished "rank again" run, shown once as an Undo toast.
  const againIds = list?.lastAgain?.ids;
  const againDone = list ? isDone(list.sort) : false;
  useEffect(() => {
    if (!list || !againIds || !againDone) return;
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
    list?.sort.sorted ?? [],
    (id, index) => {
      if (!list) return;
      setSort(list.id, move(list.sort, id, index));
      hintMoved();
    },
    {
      onDragEnd: () => (dragEnded.current = performance.now()),
      onDragCancel: () => (dragEnded.current = performance.now()),
    },
  );

  if (!list) return <LoadGate status={status} retry={retry} />;

  const done = isDone(list.sort);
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

  function toggle(id: string) {
    setSelected((s) =>
      s.includes(id) ? s.filter((x) => x !== id) : [...s, id],
    );
  }

  async function add() {
    setAddingNow(true);
    try {
      await addToList(list!.id, newItems);
      setAdding(false);
      setNewItems([]);
      void navigate({ to: '/lists/$listId/rank', params: { listId } });
    } catch (e) {
      showError(messageOf(e));
    } finally {
      setAddingNow(false);
    }
  }

  return (
    <main
      className="flex flex-col gap-5 py-4"
      // Right after the ranking screen hands over, extra taps from the last
      // answers must not open sheets or start things.
      onClickCapture={(e) => {
        if (!resultsTapBlocked()) return;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight">
            {list.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            {done
              ? selecting
                ? 'Tick the items to rank again.'
                : 'Tap an item for options, or hold and drag to reorder.'
              : 'Ranked so far.'}
          </p>
        </div>
        <div className="flex gap-1">
          {done && ranked.length > 0 && (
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
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAdding((a) => !a)}
          >
            <Plus /> Add
          </Button>
          <SettingsSheet list={list} className="size-8" popoverSide="bottom" />
        </div>
      </div>

      {list.triage && (
        <div className="flex items-center gap-4 rounded-lg border bg-accent p-4">
          <span className="flex-1 text-sm">
            {list.triage.queue.length > 0
              ? `${list.triage.queue.length} items still to swipe through`
              : 'Swiping done, ready to rank'}
          </span>
          <Link to="/lists/$listId/rank" params={{ listId }}>
            <Button>Continue</Button>
          </Link>
        </div>
      )}

      {!done && !list.triage && (
        <div className="flex items-center gap-4 rounded-lg border bg-accent p-4">
          <div className="flex flex-1 flex-col gap-2">
            <span className="text-sm">
              {list.again
                ? `Ranking ${list.again.ids.length === 1 ? 'one item' : `${list.again.ids.length} items`} again`
                : `${list.sort.sorted.length} of ${total} placed`}
            </span>
            {!list.again && <Progress value={progress(list.sort)} />}
          </div>
          {list.again && (
            <Button variant="ghost" onClick={() => cancelRankAgain(list.id)}>
              Cancel
            </Button>
          )}
          <Link to="/lists/$listId/rank" params={{ listId }}>
            <Button>Continue</Button>
          </Link>
        </div>
      )}

      {adding && (
        <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
          <ItemEntry onChange={setNewItems} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button
              disabled={newItems.length === 0 || addingNow}
              onClick={() => void add()}
            >
              {addingNow
                ? 'Adding…'
                : `Add ${newItems.length || ''} and rank them`}
            </Button>
          </div>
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

      <ItemDetail
        sheet
        item={sheetItem}
        onClose={closeSheet}
        actions={
          sheetItem && (
            <ItemActions
              rank={rankOf}
              count={ranked.length}
              hasImage={hasImage(sheetItem)}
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
              onImage={async (file) => {
                if (!isImageFile(file)) throw new Error('not an image');
                await setItemImage(
                  list.id,
                  sheetItem.id,
                  await prepareImage(file),
                );
              }}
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
              onRemove={() => {
                const removed = sheetItem;
                const before = removeFromList(list.id, removed.id);
                closeSheet();
                if (before)
                  showToast({
                    message: `Removed ${removed.label}`,
                    undo: () => restoreSnapshot(before),
                    onDone: () => void finishRemove(list.id, removed),
                  });
              }}
            />
          )
        }
      />
    </main>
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
      aria-label={selecting ? undefined : `${index + 1}. ${item.label}, open`}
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
      {editable && <GripCue />}
    </li>
  );
}
