import { DeadEnd } from '@/components/dead-end';
import { Button } from '@/components/ui/button';
import type { LoadStatus } from '@/lib/lists';

/** What a page shows instead of its list: loading, a way to retry, or that it's gone. */
export function LoadGate({
  status,
  retry,
}: {
  status: LoadStatus;
  retry: () => void;
}) {
  if (status === 'missing')
    return <DeadEnd>That list doesn’t exist or was deleted.</DeadEnd>;
  if (status === 'error')
    return (
      <main
        role="alert"
        className="flex flex-col items-center gap-3 py-16 text-center"
      >
        <p className="text-muted-foreground">
          Can’t reach the server. Check your connection.
        </p>
        <Button variant="outline" onClick={retry}>
          Try again
        </Button>
      </main>
    );
  return (
    <main className="py-16 text-center text-sm text-muted-foreground">
      Loading…
    </main>
  );
}
