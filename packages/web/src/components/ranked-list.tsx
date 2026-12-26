import { CopiesPill } from '@/components/copies-pill';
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
import { GripVertical } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Thumb } from '@/components/thumb';
import { question, type SortState } from '@/lib/insertion';
import { moveRanked, type Item } from '@/lib/lists';
import { cn } from '@/lib/utils';

/** Where the item that was just placed landed. */
export interface Landed {
  id: string;
  /** Zero-based index in the ranked list. */
  index: number;
  key: number;
}

/** What the progress sidebar and sheet need from the ranking page. */
export interface SidebarProps {
  listId: string;
  sort: SortState;
  byId: Map<string, Item>;
  landed: Landed | null;
}

/**
 * The ranked list so far, with a bracket over the range the current item can
 * still go in, the item it is being compared with, and a flash where the last
 * item landed. Rows can be dragged to reorder during ranking.
 */
export function RankedList({ listId, sort, byId, landed }: SidebarProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const q = question(sort);
  const opponentIndex = q ? sort.sorted.indexOf(q.opponent) : -1;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  // Keep the bracket in view: centre the item being compared with.
  useEffect(() => {
    const box = scroller.current;
    const row = box?.querySelector<HTMLElement>(
      `[data-row="${opponentIndex}"]`,
    );
    if (!box || !row) return;
    box.scrollTo({
      top: row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2,
      behavior: 'smooth',
    });
  }, [opponentIndex, sort.lo, sort.hi]);

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    moveRanked(listId, String(active.id), sort.sorted.indexOf(String(over.id)));
  }

  const landedLabel = landed ? byId.get(landed.id)?.label : undefined;
  const current = q ? byId.get(q.current)?.label : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-1 border-b px-3 py-2 text-xs">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-medium">Ranked so far</span>
          <span className="text-muted-foreground tabular-nums">
            {sort.pending.length} to place
          </span>
        </div>
        {current && (
          <div className="truncate text-muted-foreground">
            Placing{' '}
            <span className="font-medium text-foreground">{current}</span>
          </div>
        )}
        <div
          aria-live="polite"
          className={cn(
            'h-5 truncate rounded bg-primary/15 px-1.5 leading-5 font-medium text-primary transition-opacity duration-500',
            landedLabel ? 'opacity-100' : 'opacity-0',
          )}
        >
          {landedLabel && landed ? `${landedLabel} → #${landed.index + 1}` : ''}
        </div>
      </div>
      <div
        ref={scroller}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-2"
      >
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
        >
          <SortableContext
            items={sort.sorted}
            strategy={verticalListSortingStrategy}
          >
            <ol className="flex flex-col">
              {sort.sorted.map((id, index) => {
                const item = byId.get(id);
                if (!item) return null;
                const inRange = index >= sort.lo && index < sort.hi;
                return (
                  <Row
                    key={id}
                    item={item}
                    index={index}
                    inRange={inRange}
                    first={inRange && index === sort.lo}
                    last={inRange && index === sort.hi - 1}
                    opponent={index === opponentIndex}
                    landed={landed?.id === id ? landed.key : null}
                  />
                );
              })}
            </ol>
          </SortableContext>
        </DndContext>
      </div>
    </div>
  );
}

function Row({
  item,
  index,
  inRange,
  first,
  last,
  opponent,
  landed,
}: {
  item: Item;
  index: number;
  inRange: boolean;
  first: boolean;
  last: boolean;
  opponent: boolean;
  landed: number | null;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });

  return (
    <li
      ref={setNodeRef}
      data-row={index}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'flex items-center gap-2 border-l-2 border-transparent py-1 pr-1 pl-2 text-sm transition-colors duration-700',
        inRange && 'border-primary bg-primary/10',
        first && 'rounded-tl-md',
        last && 'rounded-bl-md',
        opponent && 'bg-primary/25 font-medium',
        landed !== null && 'bg-primary/30 ring-2 ring-primary ring-inset',
        isDragging && 'relative z-10 rounded-md bg-card shadow-lg',
      )}
    >
      <span className="w-6 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        {index + 1}
      </span>
      <Thumb item={item} className="size-6 rounded text-[10px]" />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      <CopiesPill copies={item.copies} className="px-1.5 text-[10px]" />
      {opponent && (
        <span className="shrink-0 rounded bg-primary px-1 text-[10px] font-medium text-primary-foreground">
          vs
        </span>
      )}
      <span
        {...attributes}
        {...listeners}
        className="flex size-7 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
        aria-label={`Drag ${item.label}`}
      >
        <GripVertical className="size-4" />
      </span>
    </li>
  );
}
