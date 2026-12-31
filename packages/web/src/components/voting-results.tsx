import { useState, type ReactNode, type RefObject } from 'react';
import type { List } from '@/lib/lists';
import type { OwnerResults, VotingEntry } from 'shared';
import { ConfirmDialog } from '@/components/confirm-dialog';
import {
  ByPerson,
  GroupRankingList,
  HeadToHeadSheet,
  TieCard,
  cutFor,
  pickedWords,
  resolutionText,
} from '@/components/voting-view';
import { Button } from '@/components/ui/button';
import { messageOf } from '@/lib/api';
import { winnerReason } from '@/lib/voting-lines';
import { reopenTie, runDraft } from '@/lib/results';
import { showError } from '@/lib/toast';
import { cn } from '@/lib/utils';

const persons = (n: number) => (n === 1 ? '1 person' : `${n} people`);

/**
 * The owner's results for Pick one and Pick top N: the headline (or the tie
 * to settle), the summary facts, the Share card, then the group ranking with
 * head-to-head counts on tap. See "Round mode: voting" in DESIGN.md.
 */
export function VotingResults({
  list,
  results,
  onRan,
  summaryRef,
  flash,
  shareCard,
}: {
  list: List;
  results: OwnerResults;
  onRan: () => void;
  summaryRef: RefObject<HTMLDivElement | null>;
  flash: boolean;
  shareCard: ReactNode;
}) {
  const v = results.voting!;
  const mode = list.settings.mode === 'topN' ? 'topN' : 'pickOne';
  const cut = cutFor(v.ranking, mode, list.settings.topN, v.run.resolutions);
  const [open, setOpen] = useState<VotingEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const when = new Date(v.run.ranAt).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  const winner = cut.top[0];
  const entry = (id: string | undefined) =>
    v.ranking.order.find((o) => o.id === id);

  async function again() {
    setConfirm(false);
    setBusy(true);
    try {
      await runDraft(list.id);
      onRan();
    } catch (e) {
      showError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const subtitle =
    mode === 'pickOne'
      ? cut.tie
        ? null
        : v.run.condorcetWinner !== null && v.run.condorcetWinner === winner
          ? 'Beat every other option head to head'
          : cut.resolution
            ? null
            : winnerReason(v.ranking)
      : cut.tie
        ? null
        : `Top ${cut.top.length}${cut.top.length !== list.settings.topN ? ` (${list.settings.topN} asked for)` : ''}, from ${v.ranking.order.length} options`;

  return (
    <section aria-label="Group results" className="flex flex-col gap-4">
      <div ref={summaryRef} className="scroll-mt-16">
        {cut.tie ? (
          <TieCard
            listId={list.id}
            ranking={v.ranking}
            tie={cut.tie}
            mode={mode}
          />
        ) : (
          <div
            className={cn(
              'flex flex-col gap-3 rounded-lg border bg-card p-4 transition-shadow duration-700',
              flash && 'ring-2 ring-primary/60',
            )}
          >
            <div className="flex flex-col gap-0.5">
              <h2 className="text-lg font-semibold tracking-tight break-words">
                {pickedWords(v.ranking, mode, cut)}
              </h2>
              {subtitle && (
                <p className="text-sm text-muted-foreground">{subtitle}</p>
              )}
              {mode === 'pickOne' && cut.resolution && (
                <p className="text-sm text-muted-foreground">
                  Tied with{' '}
                  {cut.resolution.tied
                    .filter((id) => !cut.top.includes(id))
                    .map((id) => entry(id)?.label ?? 'Item')
                    .join(', ')}
                </p>
              )}
            </div>
            {cut.resolution && (
              <p className="flex flex-wrap items-center gap-x-2 text-sm">
                <span>{resolutionText(cut.resolution)}</span>
                <button
                  type="button"
                  className="min-h-11 cursor-pointer text-muted-foreground underline underline-offset-4"
                  onClick={() =>
                    void reopenTie(list.id).catch((e) =>
                      showError(messageOf(e)),
                    )
                  }
                >
                  Change
                </button>
              </p>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1 text-sm text-muted-foreground">
        <p>
          Run {when} · {persons(v.run.people.length)} counted
          {v.run.swipeOnly > 0 && ` (${v.run.swipeOnly} only swiped)`}
        </p>
        {v.run.leftOut.length > 0 && (
          <p>
            Not counted:{' '}
            {v.run.leftOut
              .map(
                (p) =>
                  `${p.name} (${p.gone ? p.gone : p.reason === 'notFinished' ? 'not finished' : 'nothing decided'})`,
              )
              .join(', ')}
          </p>
        )}
      </div>
      {results.changedSince > 0 && (
        <div className="flex flex-col gap-2 rounded-md bg-accent p-3">
          <p className="text-sm">
            {results.changedSince === 1
              ? '1 person has'
              : `${results.changedSince} people have`}{' '}
            changed their ranking since this run.
          </p>
          <div className="flex justify-end">
            <Button
              variant="outline"
              className="h-11"
              disabled={busy}
              onClick={() =>
                list.settings.resultsShared ? setConfirm(true) : void again()
              }
            >
              Run again with latest rankings
            </Button>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        title="Run again?"
        confirmLabel="Run again"
        neutral
        onConfirm={() => void again()}
        onClose={() => setConfirm(false)}
      >
        <p>Results are shared, so everyone will see the new ones.</p>
        <p className="text-muted-foreground">
          The ranking can change for everyone, not only for people who changed
          theirs.
        </p>
      </ConfirmDialog>
      {shareCard}
      <h3 className="text-lg font-semibold tracking-tight">Group ranking</h3>
      <GroupRankingList
        ranking={v.ranking}
        mode={mode}
        cut={cut}
        onOpen={setOpen}
      />
      <ByPerson people={v.byPerson} />
      {open && (
        <HeadToHeadSheet
          ranking={v.ranking}
          entry={open}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}
