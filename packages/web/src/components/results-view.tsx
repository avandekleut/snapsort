import { Lock } from 'lucide-react';
import { useState } from 'react';
import type { DraftAssignment, OwnerResults, Received } from 'shared';
import { AssignmentSheet } from '@/components/assignment-sheet';
import { CopiesPill } from '@/components/copies-pill';
import { RankChip } from '@/components/rank-chip';
import { Segmented } from '@/components/segmented';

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
export function RunBreakdown({
  listId,
  results,
}: {
  listId: string;
  results: OwnerResults;
}) {
  const [view, setView] = useState<View>('person');
  const [open, setOpen] = useState<DraftAssignment | null>(null);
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
  // The sheet reads the assignment fresh, so it follows the rerun after a change.
  const current = open
    ? (results.assignments.find(
        (a) => a.userId === open.userId && a.itemId === open.itemId,
      ) ?? null)
    : null;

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
                {(byPerson.get(p.userId) ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Nothing this time
                  </p>
                ) : (
                  <ul className="flex flex-col">
                    {(byPerson.get(p.userId) ?? []).map((a) => (
                      <AssignmentRow
                        key={a.itemId}
                        assignment={a}
                        text={label.get(a.itemId) ?? 'Item'}
                        onOpen={() => setOpen(a)}
                      />
                    ))}
                  </ul>
                )}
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
                    <ul className="flex flex-col">
                      {got.map((a, k) => (
                        <AssignmentRow
                          key={`${a.userId}-${k}`}
                          assignment={a}
                          text={name.get(a.userId) ?? 'Someone'}
                          onOpen={() => setOpen(a)}
                        />
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
      </ul>
      {current && (
        <AssignmentSheet
          listId={listId}
          results={results}
          assignment={current}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

/** One assignment in the owner's results: tap it to lock it or give it to someone else. */
function AssignmentRow({
  assignment: a,
  text,
  onOpen,
}: {
  assignment: DraftAssignment;
  text: string;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${text}${a.locked ? ', locked' : ''}, change`}
        className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent"
      >
        <span className="min-w-0 flex-1 truncate">{text}</span>
        {a.handedOut && (
          <span className="shrink-0 text-xs text-muted-foreground">
            handed out
          </span>
        )}
        {a.locked && (
          <Lock
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground"
          />
        )}
        <RankChip rank={a.rank} unwanted={a.unwanted} />
      </button>
    </li>
  );
}
