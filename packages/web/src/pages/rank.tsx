import { Link, Navigate } from '@tanstack/react-router';
import { Equal, Undo2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { hasImage, Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  answer,
  isDone,
  progress,
  question,
  type Answer,
} from '@/lib/insertion';
import { setSort, undo, useList, type Item } from '@/lib/lists';
import { cn } from '@/lib/utils';
import { rankRoute } from '@/router';

/** Which side the item being placed goes on, mixed up so neither side is favoured. */
function currentFirst(current: string, opponent: string) {
  let hash = 0;
  for (const c of current + opponent) hash = (hash * 31 + c.charCodeAt(0)) | 0;
  return (hash & 1) === 0;
}

export function RankPage() {
  const { listId } = rankRoute.useParams();
  const list = useList(listId);
  const [picked, setPicked] = useState<number | null>(null);

  const q = list ? question(list.sort) : null;
  const flip = q ? !currentFirst(q.current, q.opponent) : false;
  const sides: Answer[] = flip
    ? ['opponent', 'current']
    : ['current', 'opponent'];

  const choose = useCallback(
    (choice: Answer, side: number | null) => {
      if (!list || picked !== null) return;
      setPicked(side ?? -1);
      setTimeout(() => {
        setSort(list.id, answer(list.sort, choice));
        setPicked(null);
      }, 160);
    },
    [list, picked],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!list || e.metaKey || e.ctrlKey || e.altKey) return;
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
  }, [list, choose, sides]);

  if (!list) return <Navigate to="/" />;
  if (isDone(list.sort) || !q) {
    return <Navigate to="/lists/$listId" params={{ listId }} />;
  }

  const byId = new Map(list.items.map((item) => [item.id, item]));
  const pair = flip ? [q.opponent, q.current] : [q.current, q.opponent];
  const placed = list.sort.sorted.length;

  return (
    <main className="flex flex-1 flex-col gap-4 py-2">
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-4 text-sm">
          <Link
            to="/lists/$listId"
            params={{ listId }}
            className="truncate font-medium hover:underline"
          >
            {list.name}
          </Link>
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {placed} of {list.items.length} placed
          </span>
        </div>
        <Progress value={progress(list.sort)} />
      </div>

      <p className="text-center text-sm text-muted-foreground">
        Which do you prefer?
      </p>

      <div className="relative grid flex-1 grid-rows-2 gap-3 sm:grid-cols-2 sm:grid-rows-1">
        <AnimatePresence mode="popLayout" initial={false}>
          {pair.map((id, side) => (
            <motion.div
              key={`${q.current}:${q.opponent}:${list.sort.answered}:${side}`}
              className="min-h-0"
              initial={{ opacity: 0, y: 12 }}
              animate={{
                opacity: picked !== null && picked !== side ? 0.4 : 1,
                y: 0,
                scale: picked === side ? 1.03 : 1,
              }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            >
              <Choice
                item={byId.get(id)!}
                keyHint={side === 0 ? '←' : '→'}
                onClick={() => choose(sides[side]!, side)}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          onClick={() => undo(list.id)}
          disabled={list.history.length === 0}
        >
          <Undo2 /> Undo
        </Button>
        <Button variant="outline" onClick={() => choose('tie', null)}>
          <Equal /> Can’t decide
        </Button>
      </div>
    </main>
  );
}

function Choice({
  item,
  keyHint,
  onClick,
}: {
  item: Item;
  keyHint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group relative flex h-full w-full cursor-pointer flex-col overflow-hidden rounded-xl border bg-card text-left shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      {hasImage(item) ? (
        <>
          <Thumb
            item={item}
            size="full"
            className="size-auto min-h-0 flex-1 rounded-none"
          />
          <div className="p-3 font-medium">{item.label}</div>
        </>
      ) : (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-xl font-semibold text-balance sm:text-2xl">
          {item.label}
        </div>
      )}
      <span className="absolute top-2 right-2 hidden rounded bg-muted px-1.5 text-xs text-muted-foreground sm:block">
        {keyHint}
      </span>
    </button>
  );
}
