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
  lastResort,
}: {
  rank: number;
  unwanted: boolean;
  /** Given out by "Hand them out": one marker instead of "not interested". */
  lastResort?: boolean;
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
      {lastResort
        ? 'last resort'
        : unwanted
          ? 'not interested'
          : `${ordinal(rank)} choice`}
    </span>
  );
}
