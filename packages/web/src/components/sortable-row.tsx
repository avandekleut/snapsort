import {
  KeyboardSensor,
  type KeyboardSensorProps,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { projectedIndex } from '@/lib/drag-rank';
import { KeyQueue } from '@/lib/key-queue';
import { hintDone, hintText, markHintDone } from '@/lib/drag-hint';
import { useMediaQuery } from '@/lib/use-media-query';
import { cn } from '@/lib/utils';

/** Text fields inside a row keep their own mouse and touch handling. */
function fromField(event: Event): boolean {
  const el = event.target as HTMLElement | null;
  return !!el?.closest('input, textarea, select');
}

class RowMouseSensor extends MouseSensor {
  static activators = [
    {
      eventName: 'onMouseDown' as const,
      handler: ({ nativeEvent }: { nativeEvent: MouseEvent }) =>
        nativeEvent.button === 0 && !fromField(nativeEvent),
    },
  ];
}

class RowTouchSensor extends TouchSensor {
  static activators = [
    {
      eventName: 'onTouchStart' as const,
      handler: ({ nativeEvent }: { nativeEvent: TouchEvent }) =>
        nativeEvent.touches.length === 1 && !fromField(nativeEvent),
    },
  ];
}

const HANDLED_CODES = [
  'Space',
  'Enter',
  'Escape',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
];

/** A keyboard sensor that takes one step at a time (see `KeyQueue`). */
class RowKeyboardSensor extends KeyboardSensor {
  constructor(props: KeyboardSensorProps) {
    super(props);
    // dnd-kit keeps its key handler as an instance field and attaches it
    // after this constructor, so swap it for one that queues the keys.
    const handle = (this as unknown as Handler).handleKeyDown;
    const keys = new KeyQueue<Event>(
      (event) => handle(event),
      () => {
        const rect = props.context.current.collisionRect;
        return rect ? `${rect.left},${rect.top}` : '';
      },
      (fn) => requestAnimationFrame(fn),
    );
    const seen = new WeakSet<Event>();
    const accept = (event: Event) => {
      if (event === props.event || seen.has(event)) return;
      seen.add(event);
      if (event instanceof KeyboardEvent && HANDLED_CODES.includes(event.code))
        event.preventDefault();
      keys.push(event);
    };
    (this as unknown as Handler).handleKeyDown = accept;
    // dnd-kit only starts listening a tick after the pickup key, so keys
    // pressed right behind it (automation, a fast typist) would be lost.
    window.addEventListener('keydown', accept);
    setTimeout(() => window.removeEventListener('keydown', accept), 0);
  }
}

type Handler = { handleKeyDown: (event: Event) => void };

/**
 * Whole-row dragging: mouse after 5px of movement, touch after a 300ms hold
 * (a normal swipe still scrolls), keyboard with space and arrows.
 */
export function useRowSensors({ enterOpens = false } = {}) {
  return useSensors(
    useSensor(RowMouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(RowTouchSensor, {
      activationConstraint: { delay: 300, tolerance: 5 },
    }),
    useSensor(RowKeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      // Where Enter opens the row, only space picks it up (Enter still drops).
      keyboardCodes: enterOpens
        ? { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] }
        : {
            start: ['Space', 'Enter'],
            cancel: ['Escape'],
            end: ['Space', 'Enter'],
          },
    }),
  );
}

/** A small buzz when a touch drag lifts a row, where the device supports it. */
export function onLift({ activatorEvent }: DragStartEvent) {
  if (typeof TouchEvent !== 'undefined' && activatorEvent instanceof TouchEvent)
    navigator.vibrate?.(10);
}

/** How long the dropped row glows. */
const GLOW_MS = 1000;

/**
 * Live rank numbers during a drag, and a short glow on the row that moved.
 * Spread `handlers` on the DndContext; `rank(id, index)` gives the number to
 * show, `lifted(id)` and `glowing(id)` the row states.
 */
export function useDragRanks(
  ids: string[],
  onMove: (id: string, to: number) => void,
  extra: { onDragEnd?: () => void; onDragCancel?: () => void } = {},
) {
  const [active, setActive] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [glow, setGlow] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const activeIndex = active ? ids.indexOf(active) : -1;
  const overIndex = over ? ids.indexOf(over) : -1;
  const reset = () => {
    setActive(null);
    setOver(null);
  };

  return {
    handlers: {
      onDragStart: (e: DragStartEvent) => {
        clearTimeout(timer.current);
        setGlow(null);
        setActive(String(e.active.id));
        setOver(String(e.active.id));
        onLift(e);
      },
      onDragOver: ({ over }: DragOverEvent) =>
        setOver(over ? String(over.id) : null),
      onDragEnd: ({ active, over }: DragEndEvent) => {
        reset();
        extra.onDragEnd?.();
        if (!over || active.id === over.id) return;
        const id = String(active.id);
        onMove(id, ids.indexOf(String(over.id)));
        setGlow(id);
        timer.current = setTimeout(() => setGlow(null), GLOW_MS);
      },
      onDragCancel: () => {
        reset();
        extra.onDragCancel?.();
      },
    },
    /** The zero-based rank a row shows right now. */
    rank: useCallback(
      (index: number) => projectedIndex(index, activeIndex, overIndex),
      [activeIndex, overIndex],
    ),
    glowing: (id: string) => glow === id,
  };
}

/** Props that make an <li> a sortable row that is its own drag handle. */
export function useSortableRow(id: string, disabled = false) {
  const s = useSortable({ id, disabled });
  const transform = s.transform
    ? CSS.Transform.toString(
        s.isDragging
          ? { ...s.transform, scaleX: 1.02, scaleY: 1.02 }
          : s.transform,
      )
    : undefined;
  return {
    isDragging: s.isDragging,
    rowProps: {
      ref: (node: HTMLElement | null) => {
        s.setNodeRef(node);
        s.setActivatorNodeRef(node);
      },
      style: { transform, transition: s.transition },
      ...(disabled ? {} : { ...s.attributes, ...s.listeners }),
    },
  };
}

/** Classes for a draggable row: no callout or text selection, lifted look. */
export function rowClass(editable: boolean, isDragging: boolean) {
  return cn(
    editable &&
      'cursor-grab select-none [-webkit-touch-callout:none] [&_input]:select-text',
    isDragging &&
      'relative z-10 cursor-grabbing bg-[color-mix(in_oklab,var(--primary)_10%,var(--card))] shadow-lg',
  );
}

/** The row's rank number: accent-coloured while its row is lifted. */
export function rankNumberClass(isDragging: boolean) {
  return cn(isDragging && 'text-primary');
}

/** The glow on a row that was just dropped in a new place. */
export const GLOW_CLASS =
  'bg-primary/15 ring-2 ring-primary ring-inset motion-reduce:transition-none';

/** A faint grip cue, only on hover with a mouse; not shown on touch. */
export function GripCue() {
  return (
    <span
      aria-hidden
      className="hidden size-7 shrink-0 items-center justify-center text-muted-foreground opacity-0 transition-opacity group-hover:opacity-50 [@media(pointer:fine)]:flex"
    >
      <GripVertical className="size-4" />
    </span>
  );
}

/** One-time hint above a list, until the first move or a dismissal. */
export function DragHint({ shown }: { shown: boolean }) {
  const touch = useMediaQuery('(pointer: coarse)');
  const [done, setDone] = useState(hintDone);
  useEffect(() => {
    const onDone = () => setDone(true);
    window.addEventListener('snapsort:hint-done', onDone);
    return () => window.removeEventListener('snapsort:hint-done', onDone);
  }, []);
  if (!shown || done) return null;
  return (
    <div className="flex items-center justify-between gap-2 rounded-md bg-accent px-3 py-1.5 text-xs">
      <span>{hintText(touch)}</span>
      <button
        type="button"
        aria-label="Dismiss hint"
        className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
        onClick={() => {
          markHintDone();
          setDone(true);
        }}
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/** Mark the hint done when a move succeeds (it disappears on next render of the hint). */
export function hintMoved() {
  markHintDone();
  window.dispatchEvent(new Event('snapsort:hint-done'));
}
