import { cn } from '@/lib/utils';

/** A small muted "×3" pill; renders nothing when there is one copy or none. */
export function CopiesPill({
  copies,
  className,
}: {
  copies: number | undefined;
  className?: string;
}) {
  if (copies === undefined || copies <= 1) return null;
  return (
    <span
      title={`${copies} copies`}
      className={cn(
        'shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums',
        className,
      )}
    >
      ×{copies}
    </span>
  );
}
