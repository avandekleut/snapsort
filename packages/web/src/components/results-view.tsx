import { useState } from 'react';
import type { DraftAssignment, OwnerResults, Received } from 'shared';
import { CopiesPill } from '@/components/copies-pill';
import { Segmented } from '@/components/segmented';
import { cn } from '@/lib/utils';

/** 1st, 2nd, 3rd, 4th, 11th ... */
export function ordinal(n: number): string {
  const rest = n % 100;
  if (rest >= 11 && rest <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

/** How the item ranked for the person who got it. */
export function RankChip({
  rank,
  unwanted,
}: {
  rank: number;
  unwanted: boolean;
}) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums',
        unwanted
          ? 'bg-destructive/10 text-destructive'
          : rank === 1
            ? 'bg-primary/15 text-primary'
            : 'bg-muted text-muted-foreground',
      )}
    >
      {unwanted ? 'unwanted' : `${ordinal(rank)} choice`}
    </span>
  );
}

/** A person's items with the rank each had for them. */
export function ReceivedList({
  items,
  empty = 'Nothing',
}: {
  items: Received[];
  empty?: string;
}) {
  if (items.length === 0)
    return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((i) => (
        <li
          key={i.itemId}
          className="flex min-h-9 items-center justify-between gap-2 text-sm"
        >
          <span className="min-w-0 flex-1 truncate">{i.label}</span>
          <RankChip rank={i.rank} unwanted={i.unwanted} />
        </li>
      ))}
    </ul>
  );
}

type View = 'person' | 'item';

/** The latest run, By person or By item, with each assignment's rank. */
export function RunBreakdown({ results }: { results: OwnerResults }) {
  const [view, setView] = useState<View>('person');
  const run = results.run;
  if (!run) return null;
  const label = new Map(results.items.map((i) => [i.id, i.label]));
  const name = new Map(
    [...run.people, ...run.leftOut].map((p) => [p.userId, p.name]),
  );
  const byPerson = new Map<string, DraftAssignment[]>();
  const byItem = new Map<string, DraftAssignment[]>();
  for (const a of results.assignments) {
    byPerson.set(a.userId, [...(byPerson.get(a.userId) ?? []), a]);
    byItem.set(a.itemId, [...(byItem.get(a.itemId) ?? []), a]);
  }
  const received = (a: DraftAssignment): Received => ({
    itemId: a.itemId,
    label: label.get(a.itemId) ?? 'Item',
    rank: a.rank,
    unwanted: a.unwanted,
  });

  return (
    <div className="flex flex-col gap-3">
      <Segmented<View>
        label="Group results"
        value={view}
        options={[
          { value: 'person', label: 'By person' },
          { value: 'item', label: 'By item' },
        ]}
        onChange={setView}
      />
      <ul className="flex flex-col gap-2">
        {view === 'person'
          ? run.people.map((p) => (
              <li
                key={p.userId}
                className="flex flex-col gap-1 rounded-lg border bg-card p-3"
              >
                <span className="font-medium">{p.name}</span>
                <ReceivedList
                  items={(byPerson.get(p.userId) ?? []).map(received)}
                  empty="Nothing this time"
                />
              </li>
            ))
          : results.items.map((i) => {
              const got = byItem.get(i.id) ?? [];
              return (
                <li
                  key={i.id}
                  className="flex flex-col gap-1 rounded-lg border bg-card p-3"
                >
                  <span className="flex items-center gap-2 font-medium">
                    <span className="min-w-0 truncate">{i.label}</span>
                    <CopiesPill copies={i.copies} />
                    {i.left > 0 && (
                      <span className="shrink-0 text-xs font-normal text-muted-foreground">
                        {i.left} left over
                      </span>
                    )}
                  </span>
                  {got.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nobody</p>
                  ) : (
                    <ul className="flex flex-col gap-1.5">
                      {got.map((a) => (
                        <li
                          key={a.userId}
                          className="flex min-h-9 items-center justify-between gap-2 text-sm"
                        >
                          <span className="min-w-0 flex-1 truncate">
                            {name.get(a.userId) ?? 'Someone'}
                          </span>
                          <RankChip rank={a.rank} unwanted={a.unwanted} />
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
      </ul>
    </div>
  );
}
