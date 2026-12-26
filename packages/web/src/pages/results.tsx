import { CopiesPill } from '@/components/copies-pill';
import {
  DragHint,
  GripCue,
  hintMoved,
  onLift,
  rowClass,
  useRowSensors,
  useSortableRow,
} from '@/components/sortable-row';
import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import {
  ChevronRight,
  Ellipsis,
  ListRestart,
  Plus,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ItemDetail, useItemDetail } from '@/components/item-detail';
import { ItemEntry } from '@/components/item-entry';
import { SettingsSheet } from '@/components/settings-sheet';
import { hasImage, Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { isImageFile, saveImage } from '@/lib/images';
import { isDone, move, progress } from '@/lib/insertion';
import {
  addToList,
  cancelRankAgain,
  removeFromList,
  restoreItem,
  setItemImage,
  setSort,
  startRankAgain,
  undo,
  useList,
  type Item,
  type NewItem,
} from '@/lib/lists';
import { cn } from '@/lib/utils';
import { listRoute } from '@/router';

export function ResultsPage() {
  const { listId } = listRoute.useParams();
  const list = useList(listId);
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [showOut, setShowOut] = useState(false);
  const [newItems, setNewItems] = useState<NewItem[]>([]);

  const sensors = useRowSensors();
  const detail = useItemDetail();
  const [selecting, setSelecting] = useState(false);
  // In the order they were ticked.
  const [selected, setSelected] = useState<string[]>([]);
  const [bannerGone, setBannerGone] = useState(false);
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

  if (!list) return <Navigate to="/" />;

  const done = isDone(list.sort);
  const byId = new Map(list.items.map((item) => [item.id, item]));
  const ranked = list.sort.sorted.map((id) => byId.get(id)!).filter(Boolean);
  const thrownOut = list.notInterested
    .map((id) => byId.get(id)!)
    .filter(Boolean);
  const total = list.sort.sorted.length + list.sort.pending.length;

  const moveTo = (id: string, index: number) => {
    setSort(list.id, move(list.sort, id, index));
    hintMoved();
  };

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    moveTo(String(active.id), list!.sort.sorted.indexOf(String(over.id)));
  }

  function rankAgain(ids: string[]) {
    if (!startRankAgain(list!.id, ids)) return;
    setSelecting(false);
    setSelected([]);
    void navigate({ to: '/lists/$listId/rank', params: { listId } });
  }

  function toggle(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  function add() {
    addToList(list!.id, newItems);
    setAdding(false);
    setNewItems([]);
    void navigate({ to: '/lists/$listId/rank', params: { listId } });
  }

  return (
    <main className="flex flex-col gap-5 py-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight">
            {list.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            {done
              ? selecting
                ? 'Tick the items to rank again.'
                : 'Drag a row to adjust, or tap a number to move an item.'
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

      {done && list.lastAgain && !bannerGone && (
        <div className="flex items-center gap-2 rounded-lg border bg-accent p-2 pl-4 text-sm">
          <span className="min-w-0 flex-1 truncate">
            {list.lastAgain.ids.length === 1
              ? `Ranked ${byId.get(list.lastAgain.ids[0]!)?.label ?? 'item'} again`
              : `Ranked ${list.lastAgain.ids.length} items again`}
          </span>
          <Button variant="ghost" size="sm" onClick={() => undo(list.id)}>
            <Undo2 /> Undo
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label="Dismiss"
            onClick={() => setBannerGone(true)}
          >
            <X />
          </Button>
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
            <Button disabled={newItems.length === 0} onClick={add}>
              Add {newItems.length || ''} and rank them
            </Button>
          </div>
        </div>
      )}

      <DragHint shown={done && ranked.length > 1} />

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={onLift}
        onDragEnd={onDragEnd}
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
                count={ranked.length}
                editable={done && !selecting}
                selecting={selecting}
                checked={selected.includes(item.id)}
                onToggle={() => toggle(item.id)}
                flash={flash.includes(item.id)}
                onOpen={() => detail.open(item)}
                onRankAgain={() => rankAgain([item.id])}
                onMove={(to) => moveTo(item.id, to)}
                onRemove={() => removeFromList(list.id, item.id)}
                onImage={async (file) =>
                  setItemImage(list.id, item.id, await saveImage(file))
                }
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
                  className="flex items-center gap-3 rounded-lg border bg-card p-2 pr-1 text-muted-foreground"
                >
                  <Thumb item={item} className="size-10" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  <CopiesPill copies={item.copies} />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      restoreItem(list.id, item.id);
                      if (!list.triage)
                        void navigate({
                          to: '/lists/$listId/rank',
                          params: { listId },
                        });
                    }}
                  >
                    <Undo2 /> Move back
                  </Button>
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
        item={detail.item}
        onClose={detail.close}
        onRankAgain={
          done && !selecting
            ? () => {
                const item = detail.item;
                if (!item) return;
                detail.close();
                rankAgain([item.id]);
              }
            : undefined
        }
      />
    </main>
  );
}

function Row({
  item,
  index,
  count,
  editable,
  selecting,
  checked,
  onToggle,
  flash,
  onOpen,
  onRankAgain,
  onMove,
  onRemove,
  onImage,
}: {
  item: Item;
  index: number;
  count: number;
  editable: boolean;
  selecting: boolean;
  checked: boolean;
  onToggle: () => void;
  flash: boolean;
  onOpen: () => void;
  onRankAgain: () => void;
  onMove: (index: number) => void;
  onRemove: () => void;
  onImage: (file: File) => Promise<void>;
}) {
  const { isDragging, rowProps } = useSortableRow(item.id, !editable);
  const [editing, setEditing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [failed, setFailed] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  async function pick(file: File | undefined) {
    if (!file || !isImageFile(file)) return;
    setUploading(true);
    setFailed(false);
    try {
      await onImage(file);
    } catch {
      setFailed(true);
    } finally {
      setUploading(false);
    }
  }

  return (
    <li
      {...rowProps}
      data-item={item.id}
      onClick={selecting ? onToggle : undefined}
      className={cn(
        'group relative flex items-center gap-3 rounded-lg border bg-card p-2 pr-1 transition-shadow duration-700',
        rowClass(editable, isDragging),
        selecting && 'cursor-pointer',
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
      {editing ? (
        <input
          autoFocus
          type="number"
          min={1}
          max={count}
          defaultValue={index + 1}
          className="h-8 w-12 rounded-md border bg-background text-center text-sm tabular-nums"
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setEditing(false);
            if (e.key === 'Enter') {
              const to = Number(e.currentTarget.value);
              if (Number.isInteger(to)) onMove(to - 1);
              setEditing(false);
            }
          }}
        />
      ) : (
        <button
          type="button"
          disabled={!editable}
          onClick={() => setEditing(true)}
          className="h-8 w-12 shrink-0 cursor-pointer rounded-md text-sm font-semibold text-muted-foreground tabular-nums hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent"
          aria-label={`Rank ${index + 1}, move`}
        >
          {index + 1}
        </button>
      )}
      <button
        type="button"
        disabled={uploading || selecting}
        onClick={() => picker.current?.click()}
        className={cn(
          'shrink-0 cursor-pointer rounded-md hover:opacity-80 disabled:cursor-wait disabled:opacity-50',
          selecting && 'disabled:cursor-pointer disabled:opacity-100',
          failed && 'ring-2 ring-destructive',
        )}
        aria-label={`${hasImage(item) ? 'Replace' : 'Add'} image for ${item.label}`}
        title={failed ? 'Could not read that image' : 'Add or replace image'}
      >
        <Thumb item={item} className="size-10" />
      </button>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {selecting ? (
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
      ) : (
        <button
          type="button"
          onClick={onOpen}
          title="Details"
          className="min-w-0 flex-1 cursor-pointer truncate text-left hover:underline"
        >
          {item.label}
        </button>
      )}
      <CopiesPill copies={item.copies} />
      {!selecting && (
        <>
          <RowMenu label={item.label} onRankAgain={onRankAgain} />
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground"
            onClick={onRemove}
            aria-label={`Remove ${item.label}`}
          >
            <X />
          </Button>
        </>
      )}
      {editable && <GripCue />}
    </li>
  );
}

/** Row actions. Its button must not start a drag, so it keeps pointer events to itself. */
function RowMenu({
  label,
  onRankAgain,
}: {
  label: string;
  onRankAgain: () => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e instanceof PointerEvent && box.current?.contains(e.target as Node))
        return;
      setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [open]);
  const own = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div
      ref={box}
      className="relative"
      onMouseDown={own}
      onTouchStart={own}
      onKeyDown={own}
    >
      <Button
        variant="ghost"
        size="icon"
        className="size-8 text-muted-foreground"
        aria-label={`More actions for ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Ellipsis />
      </Button>
      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 z-30 mt-1 min-w-36 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          <button
            type="button"
            role="menuitem"
            autoFocus
            className="flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
            onClick={() => {
              setOpen(false);
              onRankAgain();
            }}
          >
            <ListRestart className="size-4" /> Rank again
          </button>
        </div>
      )}
    </div>
  );
}
