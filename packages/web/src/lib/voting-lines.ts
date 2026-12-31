import { rankMatrix, type TieResolution, type VotingEntry } from 'shared';
import { ordinal } from '@/components/rank-chip';

interface GroupRanking {
  order: VotingEntry[];
  matrix: number[][];
}

/**
 * What decided a Pick one winner that didn't beat every other option and
 * wasn't settled by the owner.
 */
export function winnerReason({ order, matrix }: GroupRanking): string {
  const { recordDecided } = rankMatrix(
    order.map((o) => o.id),
    matrix,
  );
  if (!recordDecided) return 'Won the closest calls';
  const [first, ...rest] = order;
  return rest.every((o) => o.beat < first!.beat)
    ? 'Most head-to-head wins'
    : 'Won on head-to-head record';
}

/** A participant's line about their own favourite. */
export function mineLine(
  mine: { id: string; label: string; place: number; tied: boolean },
  mode: 'pickOne' | 'topN',
  cut: { top: string[]; resolution: TieResolution | null },
): string {
  const start = `Your #1, ${mine.label},`;
  const chosen = cut.top.includes(mine.id);
  const settled = cut.resolution?.tied.includes(mine.id) ?? false;
  if (mode === 'pickOne' && chosen) return `${start} won.`;
  if (settled && chosen) return `${start} made the shortlist.`;
  const place = `${mine.tied ? 'tied for ' : ''}${ordinal(mine.place)}`;
  if (settled)
    return mode === 'pickOne'
      ? `${start} ${place} and lost the tie-break.`
      : `${start} ${place} and missed the shortlist.`;
  return `${start} came ${place}.`;
}
