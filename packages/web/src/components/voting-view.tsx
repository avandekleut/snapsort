import { Check, ChevronRight, Shuffle, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  cutOf,
  type GroupRanking as Ranking,
  type TieResolution,
  type VotingEntry,
} from 'shared';
import { ordinal } from '@/components/rank-chip';
import { Button } from '@/components/ui/button';
import { messageOf } from '@/lib/api';
import { reopenTie, settleTie } from '@/lib/results';
import { showError, showToast } from '@/lib/toast';
import { cn } from '@/lib/utils';

/** "Tacos", "Tacos and Sushi", "Tacos, Sushi and Thai". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The place of a tied group: "Tied for 2nd". */
const tiedFor = (place: number) => `Tied for ${ordinal(place)}`;

/** How a tie at the cut-off was settled, in words for everyone. */
export function resolutionText(r: TieResolution): string {
  if (r.how === 'picked') return `Tie broken by ${r.by}`;
  if (r.how === 'random') return 'Tie broken at random';
  return `All ${r.tied.length} tied items included`;
}

/** The cut the list's mode makes of a group ranking. */
export function cutFor(
  ranking: Ranking,
  mode: 'pickOne' | 'topN',
  topN: number,
  resolutions: TieResolution[],
) {
  const k = mode === 'pickOne' ? 1 : topN;
  return { k, ...cutOf(ranking.order, k, resolutions) };
}

/**
 * The headline of a voting result, for everyone: what the group picked (or
 * that a tie is still open). The owner's tie card adds the buttons.
 */
export function pickedWords(
  ranking: Ranking,
  mode: 'pickOne' | 'topN',
  cut: ReturnType<typeof cutFor>,
): string {
  const label = new Map(ranking.order.map((o) => [o.id, o.label]));
  const names = (ids: string[]) => ids.map((id) => label.get(id) ?? 'Item');
  if (cut.tie)
    return `${joinNames(names(cut.tie.ids))} are tied for ${ordinal(cut.tie.place)}`;
  if (mode === 'pickOne') return `${names(cut.top)[0] ?? 'Nothing'} wins`;
  return `Your top ${cut.top.length}`;
}

/** "3 wins, 1 loss": an item's head-to-head record. */
const recordOf = (e: VotingEntry) =>
  `${e.beat} ${e.beat === 1 ? 'win' : 'wins'}, ${e.losses} ${e.losses === 1 ? 'loss' : 'losses'}`;

interface Group {
  place: number;
  entries: VotingEntry[];
}

/** Consecutive entries sharing a place. */
function groupsOf(entries: VotingEntry[]): Group[] {
  const out: Group[] = [];
  for (const e of entries) {
    const last = out[out.length - 1];
    if (last && last.place === e.place) last.entries.push(e);
    else out.push({ place: e.place, entries: [e] });
  }
  return out;
}

function Row({
  entry,
  badge,
  onOpen,
}: {
  entry: VotingEntry;
  badge?: string | undefined;
  onOpen?: (() => void) | undefined;
}) {
  const body = (
    <>
      <span className="w-7 shrink-0 text-right text-sm font-medium text-muted-foreground tabular-nums">
        {entry.place}
      </span>
      <span className="line-clamp-2 min-w-0 flex-1 text-sm break-words">
        {entry.label}
      </span>
      {badge && (
        <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary">
          {badge}
        </span>
      )}
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {recordOf(entry)}
      </span>
    </>
  );
  const cls = 'flex min-h-12 w-full items-center gap-2 px-3 py-1.5 text-left';
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${entry.label}, ${ordinal(entry.place)}, ${recordOf(entry)} head to head`}
      className={cn(cls, 'cursor-pointer hover:bg-accent')}
    >
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/**
 * The group ranking: place, name and record, tied places in a bracket.
 * With a top-N cut, a line after the last one inside and the rest folded.
 * `onOpen` (owner) makes a row open its head-to-head counts.
 */
export function GroupRankingList({
  ranking,
  mode,
  cut,
  onOpen,
}: {
  ranking: Ranking;
  mode: 'pickOne' | 'topN';
  cut: ReturnType<typeof cutFor>;
  onOpen?: ((entry: VotingEntry) => void) | undefined;
}) {
  const [showRest, setShowRest] = useState(false);
  // An open tie straddles the cut: its members show with the clear ones above
  // the line, since any of them could still make it.
  const inside = new Set([...cut.top, ...(cut.tie?.ids ?? [])]);
  const insideOrder = ranking.order.filter((o) => inside.has(o.id));
  const settled = new Set(cut.top);
  // Those inside first (in their order), then the others, so a settled tie
  // shows the chosen ahead of the rest of its group.
  const entries =
    mode === 'topN'
      ? [
          ...(cut.tie
            ? insideOrder
            : cut.top.flatMap((id) =>
                ranking.order.filter((o) => o.id === id),
              )),
          ...ranking.order.filter(
            (o) => !inside.has(o.id) && !settled.has(o.id),
          ),
        ]
      : ranking.order;
  const shownCount = cut.tie ? insideOrder.length : cut.top.length;
  const shown = mode === 'topN' ? entries.slice(0, shownCount) : entries;
  const rest = mode === 'topN' ? entries.slice(shownCount) : [];
  const how = cut.resolution?.how;
  const badgeOf = (e: VotingEntry) => {
    if (!cut.resolution || !cut.resolution.chosen.includes(e.id))
      return undefined;
    return how === 'picked'
      ? 'picked'
      : how === 'random'
        ? 'drawn'
        : 'included';
  };

  const list = (xs: VotingEntry[]) =>
    groupsOf(xs).map((g) =>
      g.entries.length > 1 ? (
        <li key={g.entries[0]!.id} className="bg-accent/40">
          <p className="border-l-2 border-primary/60 px-3 pt-1.5 text-xs font-medium text-muted-foreground">
            {tiedFor(g.place)}
          </p>
          <ul className="flex flex-col divide-y border-l-2 border-primary/60">
            {g.entries.map((e) => (
              <li key={e.id}>
                <Row
                  entry={e}
                  badge={badgeOf(e)}
                  onOpen={onOpen && (() => onOpen(e))}
                />
              </li>
            ))}
          </ul>
        </li>
      ) : (
        <li key={g.entries[0]!.id}>
          <Row
            entry={g.entries[0]!}
            badge={badgeOf(g.entries[0]!)}
            onOpen={onOpen && (() => onOpen(g.entries[0]!))}
          />
        </li>
      ),
    );

  return (
    <div className="flex flex-col gap-2">
      <ul
        aria-label="Group ranking"
        className="flex flex-col divide-y rounded-lg border bg-card"
      >
        {list(shown)}
      </ul>
      {mode === 'topN' && rest.length > 0 && (
        <>
          <p
            className="flex items-center gap-2 text-xs text-muted-foreground"
            aria-label="Cut line"
          >
            <span className="h-px flex-1 bg-primary/50" />
            {cut.tie
              ? `${cut.top.length} clear, ${cut.tie.need} to settle`
              : `Top ${cut.top.length}`}
            <span className="h-px flex-1 bg-primary/50" />
          </p>
          <button
            type="button"
            aria-expanded={showRest}
            onClick={() => setShowRest((x) => !x)}
            className="flex min-h-11 cursor-pointer items-center gap-1 self-start text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ChevronRight
              className={cn(
                'size-4 transition-transform',
                showRest && 'rotate-90',
              )}
            />
            The rest ({rest.length})
          </button>
          {showRest && (
            <ul className="flex flex-col divide-y rounded-lg border bg-card">
              {list(rest)}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** One item against each other: counts of people on each side, anonymous. */
export function HeadToHeadSheet({
  ranking,
  entry,
  onClose,
}: {
  ranking: Ranking;
  entry: VotingEntry;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const at = ranking.order.findIndex((o) => o.id === entry.id);
  const rows = ranking.order
    .map((o, j) => ({
      o,
      for: ranking.matrix[at]?.[j] ?? 0,
      against: ranking.matrix[j]?.[at] ?? 0,
    }))
    .filter((r) => r.o.id !== entry.id);
  return createPortal(
    <>
      <div className="fixed inset-0 z-[60] bg-black/40" onClick={onClose} />
      <section
        role="dialog"
        aria-label={`${entry.label}, head to head`}
        className="fixed inset-x-0 bottom-0 z-[70] mx-auto flex max-h-[85dvh] max-w-xl flex-col gap-3 overflow-y-auto rounded-t-2xl border-t bg-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="line-clamp-2 text-lg font-semibold tracking-tight break-words">
              {entry.label}
            </h2>
            <p className="text-sm text-muted-foreground">
              {ordinal(entry.place)} · {recordOf(entry)} head to head
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="-mt-1 -mr-2 size-11 shrink-0"
            onClick={onClose}
            aria-label="Close"
          >
            <X />
          </Button>
        </div>
        <ul aria-label="Head to head" className="flex flex-col divide-y">
          {rows.map((r) => (
            <li
              key={r.o.id}
              className="flex min-h-11 items-center gap-2 py-1.5 text-sm"
            >
              <span className="min-w-0 flex-1">
                <span className="text-muted-foreground">vs </span>
                <span className="line-clamp-2 break-words">{r.o.label}</span>
              </span>
              <span
                className={cn(
                  'shrink-0 font-medium tabular-nums',
                  r.for > r.against && 'text-primary',
                  r.for < r.against && 'text-muted-foreground',
                )}
              >
                {r.for}–{r.against}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          People who ranked it higher, then lower. People who haven’t decided
          between the two aren’t counted.
        </p>
      </section>
    </>,
    document.body,
  );
}

/**
 * The owner's card for a tie at the cut-off: who is tied, and how to settle
 * it: pick (one, or as many as fit), draw at random, or include them all
 * (Pick top N only).
 */
export function TieCard({
  listId,
  ranking,
  tie,
  mode,
}: {
  listId: string;
  ranking: Ranking;
  tie: NonNullable<ReturnType<typeof cutFor>['tie']>;
  mode: 'pickOne' | 'topN';
}) {
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const label = new Map(ranking.order.map((o) => [o.id, o.label]));

  async function settle(body: Parameters<typeof settleTie>[1], done: string) {
    setBusy(true);
    try {
      await settleTie(listId, body);
      setPicking(false);
      setChosen([]);
      showToast({
        message: done,
        undo: () => {
          reopenTie(listId).catch((e) => showError(messageOf(e)));
        },
      });
    } catch (e) {
      showError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const toggle = (id: string) =>
    setChosen((c) =>
      c.includes(id)
        ? c.filter((x) => x !== id)
        : c.length < tie.need
          ? [...c, id]
          : tie.need === 1
            ? [id]
            : c,
    );

  return (
    <div
      role="group"
      aria-label="Tie"
      className="flex flex-col gap-3 rounded-lg border border-primary/50 bg-accent p-4"
    >
      <div className="flex flex-col gap-0.5">
        <h2 className="text-lg font-semibold tracking-tight">
          {joinNames(tie.ids.map((id) => label.get(id) ?? 'Item'))} are tied for{' '}
          {ordinal(tie.place)}
        </h2>
        <p className="text-sm text-muted-foreground">
          {tie.need === 1
            ? 'The group split evenly. Settle it to name one.'
            : `${tie.need} of them fit in the top. Settle which.`}
        </p>
      </div>
      {picking && (
        <div className="flex flex-col gap-2">
          <ul
            aria-label={tie.need === 1 ? 'Pick one' : `Pick ${tie.need}`}
            className="flex flex-col divide-y rounded-lg border bg-card"
          >
            {tie.ids.map((id) => {
              const on = chosen.includes(id);
              return (
                <li key={id}>
                  <button
                    type="button"
                    role={tie.need === 1 ? 'radio' : 'checkbox'}
                    aria-checked={on}
                    onClick={() => toggle(id)}
                    className="flex min-h-12 w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-accent"
                  >
                    <span
                      className={cn(
                        'flex size-5 shrink-0 items-center justify-center rounded-full border',
                        on &&
                          'border-primary bg-primary text-primary-foreground',
                      )}
                    >
                      {on && <Check className="size-3" />}
                    </span>
                    <span className="line-clamp-2 min-w-0 flex-1 break-words">
                      {label.get(id) ?? 'Item'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              className="h-11"
              disabled={busy}
              onClick={() => {
                setPicking(false);
                setChosen([]);
              }}
            >
              Cancel
            </Button>
            <Button
              size="lg"
              disabled={busy || chosen.length !== tie.need}
              onClick={() =>
                void settle({ how: 'picked', itemIds: chosen }, 'Tie settled')
              }
            >
              {tie.need === 1 ? 'Pick this one' : `Pick these ${tie.need}`}
            </Button>
          </div>
        </div>
      )}
      {!picking && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            className="h-11"
            disabled={busy}
            onClick={() =>
              void settle({ how: 'random' }, 'Tie broken at random')
            }
          >
            <Shuffle /> Break the tie at random
          </Button>
          {mode === 'topN' && (
            <Button
              variant="outline"
              className="h-11"
              disabled={busy}
              onClick={() =>
                void settle({ how: 'all' }, `Included all ${tie.ids.length}`)
              }
            >
              Include all {tie.ids.length}
            </Button>
          )}
          <Button size="lg" disabled={busy} onClick={() => setPicking(true)}>
            {tie.need === 1 ? 'Pick one of them' : `Choose ${tie.need} of them`}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Individual rankings, folded: each counted person's own order of what they placed. */
export function ByPerson({
  people,
}: {
  people: { name: string; items: string[] }[];
}) {
  const [open, setOpen] = useState(false);
  if (people.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
        className="flex min-h-11 cursor-pointer items-center gap-1 self-start text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ChevronRight
          className={cn('size-4 transition-transform', open && 'rotate-90')}
        />
        By person
      </button>
      {open && (
        <ul className="flex flex-col gap-2">
          {people.map((p, i) => (
            <li
              key={`${p.name}-${i}`}
              className="flex flex-col gap-1 rounded-lg border bg-card p-3"
            >
              <span className="font-medium">{p.name}</span>
              <ol className="flex flex-col gap-0.5 text-sm">
                {p.items.map((label, k) => (
                  <li key={k} className="flex gap-2">
                    <span className="w-6 shrink-0 text-right text-muted-foreground tabular-nums">
                      {k + 1}
                    </span>
                    <span className="min-w-0 flex-1 break-words">{label}</span>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
