import { closestCenter, DndContext } from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useNavigate } from '@tanstack/react-router';
import {
  ArrowDownAZ,
  ImageOff,
  ImagePlus,
  Rows2,
  Rows4,
  Shuffle,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AddItems } from '@/components/add-items';
import { ItemDetail, useItemDetail } from '@/components/item-detail';
import { ItemEditor } from '@/components/item-editor';
import { ItemRow } from '@/components/item-row';
import { ActionSheet, type SheetAction } from '@/components/sheet';
import {
  DragHint,
  hintMoved,
  useDragRanks,
  useRowSensors,
} from '@/components/sortable-row';
import { hasImage } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { messageOf } from '@/lib/api';
import { attachPhoto, useAttaching } from '@/lib/item-photo';
import {
  finishRemove,
  hasStarted,
  removeFromList,
  removeItemImage,
  restoreSnapshot,
  updateItem,
  type Item,
  type List,
} from '@/lib/lists';
import { reorderItems, shuffled, sortedAZ } from '@/lib/item-order';
import { refreshPeople, usePeople } from '@/lib/people';
import { useRowSize, type RowSize } from '@/lib/row-size';
import { showError, showToast } from '@/lib/toast';

/** The Items tab (owner only): the items, the item editor, and the add row. */
export function ItemsTab({ list }: { list: List }) {
  const listId = list.id;
  const people = usePeople(listId);
  const navigate = useNavigate();
  const [editingId, setEditingId] = useState<string | null>(null);

  const sensors = useRowSensors();
  const ids = list.items.map((i) => i.id);
  const drag = useDragRanks(ids, (id, to) => {
    const next = ids.filter((x) => x !== id);
    next.splice(to, 0, id);
    reorderItems(listId, next);
    hintMoved();
  });

  const [size, setSize] = useRowSize(listId, list.items);
  const attaching = useAttaching();
  /** The item whose ⋮ menu is open. */
  const [menuId, setMenuId] = useState<string | null>(null);
  /** One picker for every row: which item the picked photo is for. */
  const picker = useRef<HTMLInputElement>(null);
  const photoFor = useRef<string | null>(null);
  function pickPhoto(id: string) {
    photoFor.current = id;
    picker.current?.click();
  }

  const detail = useItemDetail();
  /** The one being viewed as it is now: its picture's address changes once uploaded. */
  const viewing = detail.item
    ? (list.items.find((i) => i.id === detail.item?.id) ?? null)
    : null;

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
  const menuFor = list.items.find((i) => i.id === menuId) ?? null;

  function menu(item: Item): SheetAction[] {
    const busy = attaching.has(item.id);
    return [
      {
        label: 'Copies and details…',
        icon: <SlidersHorizontal />,
        onPick: () => setEditingId(item.id),
      },
      ...(busy
        ? []
        : [
            {
              label: hasImage(item) ? 'Change photo' : 'Add photo',
              icon: <ImagePlus />,
              onPick: () => pickPhoto(item.id),
            },
          ]),
      ...(!busy && hasImage(item)
        ? [
            {
              label: 'Remove photo',
              icon: <ImageOff />,
              onPick: () => {
                removeItemImage(listId, item.id).catch((e: unknown) =>
                  showError(`Couldn't remove the picture. ${messageOf(e)}`),
                );
              },
            },
          ]
        : []),
      {
        label: 'Remove item',
        icon: <Trash2 />,
        destructive: true,
        onPick: () => remove(item),
      },
    ];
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
    <div className="flex flex-col gap-4">
      <section aria-label="Items" className="flex flex-col gap-2">
        {list.items.length > 0 && (
          <div className="flex min-h-8 items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-muted-foreground">
              {list.items.length} item{list.items.length === 1 ? '' : 's'}
            </h2>
            <div className="flex items-center gap-2">
              <SizeToggle size={size} onSize={setSize} />
              {list.items.length > 1 && <SortMenu onSort={sort} />}
            </div>
          </div>
        )}
        <DragHint shown={list.items.length > 1} opens={false} />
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
                    <ItemRow
                      key={item.id}
                      item={item}
                      size={size}
                      attaching={attaching.get(item.id)}
                      onView={() => detail.open(item)}
                      onPickPhoto={() => pickPhoto(item.id)}
                      onName={(label) => updateItem(listId, item.id, { label })}
                      onMenu={() => setMenuId(item.id)}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          )}
          <AddItems
            key={listId}
            listId={listId}
            items={list.items}
            size={size}
          />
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

      {menuFor && (
        <ActionSheet
          title={menuFor.label}
          actions={menu(menuFor)}
          onClose={() => setMenuId(null)}
        />
      )}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        aria-label="Choose a photo"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const id = photoFor.current;
          e.target.value = '';
          if (file && id) void attachPhoto(listId, id, file);
        }}
      />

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

/** Compact or large rows. */
function SizeToggle({
  size,
  onSize,
}: {
  size: RowSize;
  onSize: (size: RowSize) => void;
}) {
  return (
    <div className="flex overflow-hidden rounded-md border bg-card">
      {(
        [
          ['compact', 'Compact rows', Rows4],
          ['large', 'Large rows', Rows2],
        ] as const
      ).map(([value, name, Icon]) => (
        <button
          key={value}
          type="button"
          aria-label={name}
          title={name}
          aria-pressed={size === value}
          onClick={() => onSize(value)}
          className="flex h-8 w-9 cursor-pointer items-center justify-center text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground"
        >
          <Icon className="size-4" />
        </button>
      ))}
    </div>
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
