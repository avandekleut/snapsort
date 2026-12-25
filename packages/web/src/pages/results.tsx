import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import {
  ChevronRight,
  GripVertical,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { ItemEntry } from '@/components/item-entry';
import { hasImage, Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { isImageFile, saveImage } from '@/lib/images';
import { isDone, move, progress } from '@/lib/insertion';
import {
  addToList,
  deleteList,
  removeFromList,
  resort,
  restoreItem,
  setItemImage,
  setSort,
  updateSettings,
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
  const [confirming, setConfirming] = useState<'resort' | 'delete' | null>(
    null,
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  if (!list) return <Navigate to="/" />;

  const done = isDone(list.sort);
  const byId = new Map(list.items.map((item) => [item.id, item]));
  const ranked = list.sort.sorted.map((id) => byId.get(id)!).filter(Boolean);
  const thrownOut = list.notInterested
    .map((id) => byId.get(id)!)
    .filter(Boolean);
  const total = list.sort.sorted.length + list.sort.pending.length;

  const moveTo = (id: string, index: number) =>
    setSort(list.id, move(list.sort, id, index));

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    moveTo(String(active.id), list!.sort.sorted.indexOf(String(over.id)));
  }

  function confirm(action: 'resort' | 'delete') {
    if (confirming !== action) {
      setConfirming(action);
      setTimeout(() => setConfirming((c) => (c === action ? null : c)), 3000);
      return;
    }
    setConfirming(null);
    if (action === 'delete') {
      deleteList(list!.id);
      void navigate({ to: '/' });
    } else {
      resort(list!.id);
      void navigate({ to: '/lists/$listId/rank', params: { listId } });
    }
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
              ? 'Drag to adjust, or tap a number to move an item.'
              : 'Ranked so far.'}
          </p>
        </div>
        <div className="flex gap-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAdding((a) => !a)}
          >
            <Plus /> Add
          </Button>
          <Button variant="ghost" size="sm" onClick={() => confirm('resort')}>
            <RotateCcw /> {confirming === 'resort' ? 'Sure?' : 'Re-sort'}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => confirm('delete')}
          >
            <Trash2 /> {confirming === 'delete' ? 'Sure?' : 'Delete'}
          </Button>
        </div>
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={list.settings.sidebar}
          onChange={(e) =>
            updateSettings(list.id, { sidebar: e.target.checked })
          }
        />
        Show the ranked list beside the questions while ranking
      </label>

      <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={list.settings.notInterestedPass}
          onChange={(e) =>
            updateSettings(list.id, { notInterestedPass: e.target.checked })
          }
        />
        Swipe through new items first and throw out the ones I don’t want
      </label>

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
              {list.sort.sorted.length} of {total} placed
            </span>
            <Progress value={progress(list.sort)} />
          </div>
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

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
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
                editable={done}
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
    </main>
  );
}

function Row({
  item,
  index,
  count,
  editable,
  onMove,
  onRemove,
  onImage,
}: {
  item: Item;
  index: number;
  count: number;
  editable: boolean;
  onMove: (index: number) => void;
  onRemove: () => void;
  onImage: (file: File) => Promise<void>;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: item.id,
    disabled: !editable,
  });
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
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'flex items-center gap-3 rounded-lg border bg-card p-2 pr-1',
        isDragging && 'relative z-10 shadow-lg',
      )}
    >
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
        disabled={uploading}
        onClick={() => picker.current?.click()}
        className={cn(
          'shrink-0 cursor-pointer rounded-md hover:opacity-80 disabled:cursor-wait disabled:opacity-50',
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
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      <Button
        variant="ghost"
        size="icon"
        className="size-8 text-muted-foreground"
        onClick={onRemove}
        aria-label={`Remove ${item.label}`}
      >
        <X />
      </Button>
      {editable && (
        <span
          {...attributes}
          {...listeners}
          className="flex size-8 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
          aria-label={`Drag ${item.label}`}
        >
          <GripVertical className="size-4" />
        </span>
      )}
    </li>
  );
}
