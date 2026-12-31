import { ChevronRight, Lock } from 'lucide-react';
import { useState } from 'react';
import type { DraftAssignment, OwnerResults, Received } from 'shared';
import { AssignmentSheet } from '@/components/assignment-sheet';
import { CopiesPill } from '@/components/copies-pill';
import { RankChip } from '@/components/rank-chip';
import { Segmented } from '@/components/segmented';
import { cn } from '@/lib/utils';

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
          <span className="line-clamp-2 min-w-0 flex-1 break-words">
            {i.label}
          </span>
          <RankChip rank={i.rank} unwanted={i.unwanted} />
        </li>
      ))}
    </ul>
  );
}

type View = 'person' | 'item';

/** A person's name in a run; "(removed)" or "(left)" once they aren't in the list. */
function shownName(p: { name: string; gone?: 'removed' | 'left' | undefined }) {
  return p.gone ? `${p.name} (${p.gone})` : p.name;
}

/** The latest run, By person or By item, with each assignment's rank. */
export function RunBreakdown({
  listId,
  ownerId,
  results,
}: {
  listId: string;
  /** The owner's own row is highlighted when they rank too. */
  ownerId: string;
  results: OwnerResults;
}) {
  const [view, setView] = useState<View>('person');
  const [open, setOpen] = useState<DraftAssignment | null>(null);
  const [showUngiven, setShowUngiven] = useState(false);
  const run = results.run;
  if (!run) return null;
  const label = new Map(results.items.map((i) => [i.id, i.label]));
  const name = new Map(
    [...run.people, ...run.leftOut].map((p) => [p.userId, shownName(p)]),
  );
  const byPerson = new Map<string, DraftAssignment[]>();
  const byItem = new Map<string, DraftAssignment[]>();
  for (const a of results.assignments) {
    byPerson.set(a.userId, [...(byPerson.get(a.userId) ?? []), a]);
    byItem.set(a.itemId, [...(byItem.get(a.itemId) ?? []), a]);
  }
  const given = results.items.filter(
    (i) => (byItem.get(i.id) ?? []).length > 0,
  );
  const notGiven = results.items.filter(
    (i) => (byItem.get(i.id) ?? []).length === 0,
  );
  // Everyone has at most one item: one tight row per person instead of cards.
  const compact = run.people.every(
    (p) => (byPerson.get(p.userId) ?? []).length <= 1,
  );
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
      {view === 'person' ? (
        compact ? (
          <ul className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
            {run.people.map((p) => {
              const a = (byPerson.get(p.userId) ?? [])[0];
              const mine = p.userId === ownerId;
              return (
                <li key={p.userId} className={cn(mine && 'bg-accent')}>
                  {a ? (
                    <button
                      type="button"
                      onClick={() => setOpen(a)}
                      aria-label={`${p.name}, ${label.get(a.itemId) ?? 'Item'}${a.locked ? ', locked' : ''}, change`}
                      className="flex min-h-12 w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:bg-accent"
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-sm font-medium">
                          {shownName(p)}
                        </span>
                        <span className="line-clamp-2 text-sm break-words text-muted-foreground">
                          {label.get(a.itemId) ?? 'Item'}
                        </span>
                      </span>
                      {a.locked && (
                        <Lock
                          aria-hidden
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                      )}
                      <RankChip
                        rank={a.rank}
                        unwanted={a.unwanted}
                        lastResort={a.handedOut === true}
                      />
                    </button>
                  ) : (
                    <div className="flex min-h-12 flex-col justify-center px-3 py-1.5">
                      <span className="truncate text-sm font-medium">
                        {shownName(p)}
                      </span>
                      <span className="text-sm text-muted-foreground">
                        Nothing this time
                      </span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <ul className="flex flex-col gap-2">
            {run.people.map((p) => (
              <li
                key={p.userId}
                className={cn(
                  'flex flex-col gap-1 rounded-lg border bg-card p-3',
                  p.userId === ownerId && 'bg-accent',
                )}
              >
                <span className="font-medium">{shownName(p)}</span>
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
            ))}
          </ul>
        )
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {given.map((i) => (
              <li
                key={i.id}
                className="flex flex-col gap-1 rounded-lg border bg-card p-3"
              >
                <span className="flex items-start gap-2 font-medium">
                  <span className="line-clamp-2 min-w-0 flex-1 break-words">
                    {i.label}
                  </span>
                  <CopiesPill copies={i.copies} />
                  {i.left > 0 && (
                    <span className="shrink-0 text-xs font-normal text-muted-foreground">
                      {i.left} left over
                    </span>
                  )}
                </span>
                <ul className="flex flex-col">
                  {(byItem.get(i.id) ?? []).map((a, k) => (
                    <AssignmentRow
                      key={`${a.userId}-${k}`}
                      assignment={a}
                      text={name.get(a.userId) ?? 'Someone'}
                      highlight={a.userId === ownerId}
                      onOpen={() => setOpen(a)}
                    />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {notGiven.length > 0 && (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                aria-expanded={showUngiven}
                onClick={() => setShowUngiven((x) => !x)}
                className="flex min-h-11 cursor-pointer items-center gap-1 self-start text-sm font-medium text-muted-foreground hover:text-foreground"
              >
                <ChevronRight
                  className={cn(
                    'size-4 transition-transform',
                    showUngiven && 'rotate-90',
                  )}
                />
                Not given ({notGiven.length})
              </button>
              {showUngiven && (
                <ul className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
                  {notGiven.map((i) => (
                    <li
                      key={i.id}
                      className="flex min-h-11 items-center gap-2 px-3 py-1.5 text-sm"
                    >
                      <span className="line-clamp-2 min-w-0 flex-1 break-words">
                        {i.label}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {i.left === 1 ? '1 copy left' : `${i.left} copies left`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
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
  highlight,
  onOpen,
}: {
  assignment: DraftAssignment;
  text: string;
  highlight?: boolean;
  onOpen: () => void;
}) {
  return (
    <li className={cn(highlight && 'rounded-md bg-accent')}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${text}${a.locked ? ', locked' : ''}, change`}
        className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent"
      >
        <span className="line-clamp-2 min-w-0 flex-1 break-words">{text}</span>
        {a.locked && (
          <Lock
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground"
          />
        )}
        <RankChip
          rank={a.rank}
          unwanted={a.unwanted}
          lastResort={a.handedOut === true}
        />
      </button>
    </li>
  );
}
