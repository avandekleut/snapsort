import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { FlaskConical, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { loadSampleLists } from '@/dev/samples';
import { progress } from 'shared';
import { messageOf } from '@/lib/api';
import { needsWork, useLists } from '@/lib/lists';
import { showError } from '@/lib/toast';

export function HomePage() {
  const { lists, status, incomplete, retry } = useLists();
  const [loadingSamples, setLoadingSamples] = useState(false);

  return (
    <main className="flex flex-col gap-6 py-4">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Your lists</h1>
          <p className="text-sm text-muted-foreground">
            Pick between two at a time until everything is in order.
          </p>
        </div>
        <Link to="/new">
          <Button>
            <Plus /> New list
          </Button>
        </Link>
      </div>

      {status === 'loading' ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          Loading…
        </p>
      ) : status === 'error' ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-10 text-center text-muted-foreground"
        >
          Can’t reach the server. Check your connection.
          <Button variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : lists.length === 0 && !incomplete ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
          No lists yet. Create one to start.
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {lists.map((list) => {
            const done = !needsWork(list);
            const empty = list.items.length === 0;
            return (
              <li key={list.id}>
                <Link
                  to={
                    list.items.length < 2
                      ? '/lists/$listId/edit'
                      : done
                        ? '/lists/$listId'
                        : '/lists/$listId/rank'
                  }
                  params={{ listId: list.id }}
                  className="flex items-center gap-4 rounded-lg border bg-card p-4 transition-colors hover:bg-muted"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{list.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {empty
                        ? 'No items yet'
                        : `${list.items.length - list.notInterested.length} items · ${done ? 'ranked' : 'in progress'}`}
                    </div>
                  </div>
                  {!done && !list.triage && (
                    <Progress value={progress(list.sort)} className="w-24" />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {incomplete && status === 'ready' && (
        <p role="alert" className="text-sm text-muted-foreground">
          Some lists didn’t load.{' '}
          <button type="button" className="underline" onClick={retry}>
            Try again
          </button>
        </p>
      )}

      {(import.meta.env.DEV || import.meta.env.VITE_SAMPLES === '1') && (
        <Button
          variant="outline"
          className="self-start"
          disabled={loadingSamples}
          onClick={() => {
            setLoadingSamples(true);
            loadSampleLists(lists)
              .catch((e: unknown) => showError(messageOf(e)))
              .finally(() => setLoadingSamples(false));
          }}
        >
          <FlaskConical /> Load sample lists
        </Button>
      )}
    </main>
  );
}
