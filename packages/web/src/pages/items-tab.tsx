import { closestCenter, DndContext } from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useNavigate } from '@tanstack/react-router';
import { ArrowDownAZ, Shuffle } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AddItems } from '@/components/add-items';
import { CopiesPill } from '@/components/copies-pill';
import { ItemDetail, useItemDetail } from '@/components/item-detail';
import { ItemEditor } from '@/components/item-editor';
import { ItemNameField } from '@/components/item-name-field';
import {
  DragHint,
  GripCue,
  hintMoved,
  rowClass,
  useDragRanks,
  useRowSensors,
  useSortableRow,
} from '@/components/sortable-row';
import { Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import {
  finishRemove,
  hasStarted,
  removeFromList,
  restoreSnapshot,
  updateItem,
  type Item,
  type List,
} from '@/lib/lists';
import { reorderItems, shuffled, sortedAZ } from '@/lib/item-order';
import { refreshPeople, usePeople } from '@/lib/people';
import { isUnnamed } from '@/lib/photos';
import { DRAG_RELEASE_MS, tapBlocked } from '@/lib/tap-guard';
import { showToast } from '@/lib/toast';
import { cn } from '@/lib/utils';

/** The Items tab (owner only): the items, the item editor, and the add row. */
export function ItemsTab({ list }: { list: List }) {
  const listId = list.id;
  const people = usePeople(listId);
  const navigate = useNavigate();
  const [editingId, setEditingId] = useState<string | null>(null);

  const sensors = useRowSensors({ enterOpens: true });
  const dragEnded = useRef<number | null>(null);
  const ids = list.items.map((i) => i.id);
  const drag = useDragRanks(
    ids,
    (id, to) => {
      const next = ids.filter((x) => x !== id);
      next.splice(to, 0, id);
      reorderItems(listId, next);
      hintMoved();
    },
    {
      onDragEnd: () => (dragEnded.current = performance.now()),
      onDragCancel: () => (dragEnded.current = performance.now()),
    },
  );

  const detail = useItemDetail();
  /** The one being viewed as it is now: its picture's address changes once uploaded. */
  const viewing = detail.item
    ? (list.items.find((i) => i.id === detail.item?.id) ?? null)
    : null;

  /** A tap, not the click that follows letting go of a drag. */
  const tapped = () =>
    !tapBlocked(performance.now(), dragEnded.current, DRAG_RELEASE_MS);

  function openEditor(id: string) {
    if (tapped()) setEditingId(id);
  }

  function sort(how: 'az' | 'shuffle') {
    const before = reorderItems(
      listId,
      how === 'az' ? sortedAZ(list.items) : shuffled(list.items),
    );
    showToast({
      message: before
        ? how === 'az'
          ? 'Sorted A to Z'
          : 'Shuffled'
        : 'Already in that order',
      ...(before ? { undo: () => void reorderItems(listId, before) } : {}),
    });
  }

  const started = hasStarted(list);
  const editing = list.items.find((i) => i.id === editingId) ?? null;

  function remove(item: Item) {
    const before = removeFromList(list.id, item.id);
    setEditingId(null);
    if (before)
      showToast({
        message: `Removed ${item.label}`,
        undo: () => restoreSnapshot(before),
        onDone: () => {
          void finishRemove(list.id, item).then(() => refreshPeople(list.id));
        },
      });
  }

  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Items" className="flex flex-col gap-2">
        {list.items.length > 0 && (
          <div className="flex min-h-8 items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-muted-foreground">
              {list.items.length} item{list.items.length === 1 ? '' : 's'}
            </h2>
            {list.items.length > 1 && <SortMenu onSort={sort} />}
          </div>
        )}
        <DragHint shown={list.items.length > 1} />
        <div className="flex flex-col gap-1.5">
          {list.items.length > 0 && (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              {...drag.handlers}
            >
              <SortableContext
                items={ids}
                strategy={verticalListSortingStrategy}
              >
                <ul className="flex flex-col gap-1.5">
                  {list.items.map((item) => (
                    <Row
                      key={item.id}
                      item={item}
                      onOpen={() => openEditor(item.id)}
                      onView={() => {
                        if (tapped()) detail.open(item);
                      }}
                      onName={(label) => updateItem(listId, item.id, { label })}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          )}
          <AddItems key={listId} listId={listId} items={list.items} />
        </div>
      </section>

      {!started && list.items.length >= 2 && (
        <div className="flex justify-center sm:justify-end">
          <Button
            size="lg"
            className="w-full sm:w-auto"
            onClick={() =>
              void navigate({
                to: '/lists/$listId/rank',
                params: { listId },
              })
            }
          >
            Start ranking
          </Button>
        </div>
      )}

      <ItemDetail item={viewing} onClose={detail.close} />

      <ItemEditor
        listId={list.id}
        item={editing}
        hasOthers={(people.data?.members.length ?? 0) > 0}
        onClose={() => setEditingId(null)}
        onRemove={remove}
      />
    </div>
  );
}

/**
 * One item. A photo still called "Item N" shows larger, opens full size from
 * its picture, and takes a name right in the row.
 */
function Row({
  item,
  onOpen,
  onView,
  onName,
}: {
  item: Item;
  onOpen: () => void;
  onView: () => void;
  onName: (label: string) => void;
}) {
  const unnamed = isUnnamed(item);
  const { isDragging, rowProps } = useSortableRow(item.id);
  const { onKeyDown: dragKey, ...rest } = rowProps as typeof rowProps & {
    onKeyDown?: (e: KeyboardEvent) => void;
  };
  return (
    <li
      {...rest}
      aria-label={`Edit ${item.label}`}
      onClick={onOpen}
      onKeyDown={(e) => {
        dragKey?.(e);
        if (isDragging || e.target !== e.currentTarget) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          onOpen();
        }
      }}
      className={cn(
        'group flex min-h-14 w-full items-center gap-3 rounded-lg border bg-card p-2 text-left hover:bg-muted/50',
        rowClass(true, isDragging),
        !isDragging && 'cursor-pointer',
      )}
    >
      {unnamed ? (
        <button
          type="button"
          aria-label={`View photo of ${item.label}`}
          onClick={(e) => {
            e.stopPropagation();
            onView();
          }}
          className="shrink-0 cursor-zoom-in rounded-md"
        >
          <Thumb item={item} className="size-16" />
        </button>
      ) : (
        <Thumb item={item} className="size-10 shrink-0" />
      )}
      <span className="min-w-0 flex-1">
        {unnamed ? (
          <ItemNameField id={item.id} label={item.label} onName={onName} />
        ) : (
          <span className="block truncate">{item.label}</span>
        )}
        {item.details && (
          <span className="block truncate text-xs text-muted-foreground">
            {Object.values(item.details).join(' · ')}
          </span>
        )}
      </span>
      <CopiesPill copies={item.copies} />
      <GripCue />
    </li>
  );
}

/** The Sort button: A to Z or Shuffle, each with an undo toast. */
function SortMenu({ onSort }: { onSort: (how: 'az' | 'shuffle') => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const item =
    'flex h-11 w-full cursor-pointer items-center gap-2 px-3 text-left text-sm hover:bg-muted [&_svg]:size-4';
  return (
    <div ref={box} className="relative">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
      >
        Sort
      </Button>
      {open && (
        <div
          role="menu"
          className="absolute top-9 right-0 z-30 w-40 overflow-hidden rounded-lg border bg-card py-1 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              setOpen(false);
              onSort('az');
            }}
          >
            <ArrowDownAZ /> A to Z
          </button>
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              setOpen(false);
              onSort('shuffle');
            }}
          >
            <Shuffle /> Shuffle
          </button>
        </div>
      )}
    </div>
  );
}
