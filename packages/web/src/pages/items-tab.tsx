import { closestCenter, DndContext } from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useNavigate } from '@tanstack/react-router';
import { ArrowDownAZ, Shuffle } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CopiesPill } from '@/components/copies-pill';
import { ItemEditor } from '@/components/item-editor';
import { ItemEntry } from '@/components/item-entry';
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
import { messageOf } from '@/lib/api';
import {
  addToList,
  finishRemove,
  hasStarted,
  removeFromList,
  restoreSnapshot,
  type Item,
  type List,
  type NewItem,
} from '@/lib/lists';
import { reorderItems, shuffled, sortedAZ } from '@/lib/item-order';
import { refreshPeople, usePeople } from '@/lib/people';
import { DRAG_RELEASE_MS, tapBlocked } from '@/lib/tap-guard';
import { showError, showToast } from '@/lib/toast';
import { cn } from '@/lib/utils';

/** The Items tab (owner only): the items, the item editor, and adding more. */
export function ItemsTab({ list }: { list: List }) {
  const listId = list.id;
  const people = usePeople(listId);
  const navigate = useNavigate();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newItems, setNewItems] = useState<NewItem[]>([]);
  const [entryKey, setEntryKey] = useState(0);
  const [adding, setAdding] = useState(false);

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

  function openEditor(id: string) {
    if (tapBlocked(performance.now(), dragEnded.current, DRAG_RELEASE_MS))
      return;
    setEditingId(id);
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

  async function add() {
    setAdding(true);
    try {
      await addToList(list.id, newItems);
      void refreshPeople(list.id);
      setNewItems([]);
      setEntryKey((k) => k + 1);
    } catch (e) {
      showError(messageOf(e));
    } finally {
      setAdding(false);
    }
  }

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
    <div className={cn('flex flex-col gap-6', !started && 'pb-20')}>
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">
            {list.items.length === 0
              ? 'No items yet'
              : `${list.items.length} item${list.items.length === 1 ? '' : 's'}`}
          </h2>
          {list.items.length > 1 && <SortMenu onSort={sort} />}
        </div>
        <DragHint shown={list.items.length > 1} />
        {list.items.length > 0 && (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            {...drag.handlers}
          >
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              <ul className="flex flex-col gap-1.5">
                {list.items.map((item) => (
                  <Row
                    key={item.id}
                    item={item}
                    onOpen={() => openEditor(item.id)}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Add items</h2>
        <ItemEntry key={entryKey} onChange={setNewItems} />
        <div className="flex justify-end">
          <Button
            size="lg"
            variant={newItems.length > 0 ? 'default' : 'outline'}
            disabled={newItems.length === 0 || adding}
            onClick={() => void add()}
          >
            {adding
              ? 'Adding…'
              : newItems.length > 0
                ? `Add ${newItems.length} item${newItems.length === 1 ? '' : 's'}`
                : 'Add items'}
          </Button>
        </div>
      </section>

      {!started && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 backdrop-blur">
          <div className="mx-auto flex max-w-3xl justify-center px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:justify-end">
            <Button
              size="lg"
              className="w-full sm:w-auto"
              disabled={list.items.length < 2}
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
        </div>
      )}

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

function Row({ item, onOpen }: { item: Item; onOpen: () => void }) {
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
      <Thumb item={item} className="size-10 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{item.label}</span>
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
