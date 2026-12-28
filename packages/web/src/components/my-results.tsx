import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import type { MyResults } from 'shared';
import { ReceivedList } from '@/components/results-view';
import { ordinal } from '@/components/rank-chip';
import {
  ByPerson,
  GroupRankingList,
  cutFor,
  pickedWords,
  resolutionText,
} from '@/components/voting-view';
import type { List } from '@/lib/lists';
import { cn } from '@/lib/utils';

/** What a participant is told before the draft is shared: ranked, not run yet. */
function waitingText(list: List): string | null {
  const d = list.settings.draft;
  if (d.items === 'one') return 'You’ll get 1 item.';
  if (d.items === 'upTo') return `You’ll get up to ${d.max} items.`;
  return null;
}

/**
 * The card at the top of a participant's Ranking tab. Before the owner shares
 * results: "Ranked. The draft hasn't run yet." (once they've finished). After:
 * what they got with each item's rank, and everyone's when allowed.
 */
export function MyResultsCard({
  list,
  results,
  finished,
}: {
  list: List;
  results: MyResults | undefined;
  finished: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  if (!results) return null;
  if (!results.shared) {
    if (!finished) return null;
    const voting = list.settings.mode !== 'draft';
    const extra = voting ? null : waitingText(list);
    return (
      <section
        aria-label={voting ? 'Results' : 'Draft'}
        className="flex flex-col gap-1 rounded-lg border bg-accent p-4"
      >
        <h2 className="font-medium">
          {voting
            ? 'Ranked. The group’s pick isn’t decided yet.'
            : 'Ranked. The draft hasn’t run yet.'}
        </h2>
        {extra && <p className="text-sm text-muted-foreground">{extra}</p>}
      </section>
    );
  }
  if (results.voting) return <VotingCard list={list} results={results} />;
  return (
    <section aria-label="Draft results" className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 rounded-lg border bg-accent p-4">
        <h2 className="font-medium">You got</h2>
        {!list.settings.resultsShared && (
          <p className="text-sm text-muted-foreground">
            Only you can see this until you share the results.
          </p>
        )}
        {results.included ? (
          <ReceivedList items={results.mine} empty="No items this time." />
        ) : (
          <p className="text-sm text-muted-foreground">
            Your ranking wasn’t counted in this draft.
          </p>
        )}
      </div>
      {results.everyone && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            aria-expanded={showAll}
            onClick={() => setShowAll((x) => !x)}
            className="flex min-h-11 cursor-pointer items-center gap-1 self-start text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ChevronRight
              className={cn(
                'size-4 transition-transform',
                showAll && 'rotate-90',
              )}
            />
            See everyone’s results
          </button>
          {showAll && (
            <ul className="flex flex-col gap-2">
              {results.everyone.people.map((p) => (
                <li
                  key={p.userId}
                  className="flex flex-col gap-1 rounded-lg border bg-card p-3"
                >
                  <span className="font-medium">{p.name}</span>
                  <ReceivedList items={p.items} empty="Nothing this time" />
                </li>
              ))}
              {results.everyone.leftover > 0 && (
                <li className="text-sm text-muted-foreground">
                  {results.everyone.leftover === 1
                    ? '1 item'
                    : `${results.everyone.leftover} items`}{' '}
                  left over.
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** Pick one and Pick top N for a person: the group's pick, their own favourite's place, the ranking. */
function VotingCard({ list, results }: { list: List; results: MyResults }) {
  const v = results.voting!;
  const mode = list.settings.mode === 'topN' ? 'topN' : 'pickOne';
  const cut = cutFor(v.ranking, mode, list.settings.topN, v.run.resolutions);
  const names = (ids: string[]) =>
    ids.flatMap((id) => v.ranking.order.find((o) => o.id === id)?.label ?? []);
  const winner = names(cut.top)[0];
  const place =
    v.mineTop && (v.mineTop.tied ? 'tied for ' : '') + ordinal(v.mineTop.place);
  return (
    <section aria-label="Group results" className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 rounded-lg border bg-accent p-4">
        <h2 className="text-lg font-semibold tracking-tight break-words">
          {cut.tie
            ? pickedWords(v.ranking, mode, cut)
            : mode === 'pickOne'
              ? `The group picked ${winner ?? 'nothing'}`
              : 'The group’s shortlist'}
        </h2>
        {!list.settings.resultsShared && (
          <p className="text-sm text-muted-foreground">
            Only you can see this until you share the results.
          </p>
        )}
        {cut.tie && (
          <p className="text-sm text-muted-foreground">
            The owner will settle the tie.
          </p>
        )}
        {mode === 'topN' && !cut.tie && (
          <ol className="flex flex-col gap-0.5 text-sm">
            {names(cut.top).map((n, i) => (
              <li key={i} className="flex gap-2">
                <span className="w-6 shrink-0 text-right text-muted-foreground tabular-nums">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 break-words">{n}</span>
              </li>
            ))}
          </ol>
        )}
        {cut.resolution && (
          <p className="text-sm text-muted-foreground">
            {resolutionText(cut.resolution)}
          </p>
        )}
        {results.included && v.mineTop ? (
          <p className="text-sm">
            Your #1, {v.mineTop.label}, came {place}.
          </p>
        ) : (
          !results.included && (
            <p className="text-sm text-muted-foreground">
              Your ranking wasn’t counted.
            </p>
          )
        )}
      </div>
      <h3 className="text-sm font-medium">Group ranking</h3>
      <GroupRankingList ranking={v.ranking} mode={mode} cut={cut} />
      {v.byPerson && <ByPerson people={v.byPerson} />}
    </section>
  );
}
