import { Link } from '@tanstack/react-router';
import type { ListSummary } from 'shared';
import { useState } from 'react';
import { FlaskConical, Plus } from 'lucide-react';
import { KeepBanner } from '@/components/keep-banner';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { loadSampleLists } from '@/dev/samples';
import { messageOf } from '@/lib/api';
import { createSamples, useListSummaries } from '@/lib/lists';
import { showError } from '@/lib/toast';

/** Where this person is with a list that has items. */
function stageOf(list: ListSummary): string {
  return !list.started ? 'not started' : list.done ? 'ranked' : 'in progress';
}

export function HomePage() {
  const { lists, shared, status, retry } = useListSummaries();
  const [loadingSamples, setLoadingSamples] = useState(false);
  const [trying, setTrying] = useState(false);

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

      {status === 'ready' && <KeepBanner ownCount={lists.length} />}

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
      ) : lists.length === 0 && shared.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
          No lists yet. Create one to start.
          <div className="mt-4">
            <Button
              variant="outline"
              className="h-11"
              disabled={trying}
              onClick={() => {
                setTrying(true);
                createSamples()
                  .catch((e: unknown) => showError(messageOf(e)))
                  .finally(() => setTrying(false));
              }}
            >
              Try a sample
            </Button>
          </div>
        </div>
      ) : (
        lists.length > 0 && (
          <ul className="flex flex-col gap-2">
            {lists.map((list) => {
              const done = list.done;
              const empty = list.itemCount === 0;
              return (
                <li key={list.id}>
                  <Link
                    to="/lists/$listId"
                    params={{ listId: list.id }}
                    className="flex items-center gap-4 rounded-lg border bg-card p-4 transition-colors hover:bg-muted"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 break-words font-medium">
                        {list.name}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {empty
                          ? 'No items yet'
                          : `${list.itemCount - list.notInterestedCount} items · ${stageOf(list)}`}
                      </div>
                    </div>
                    {list.started && !done && !list.inPass && (
                      <Progress
                        value={list.progress}
                        className="w-16 shrink-0 sm:w-24"
                      />
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )
      )}

      {status === 'ready' && shared.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">
            Shared with you
          </h2>
          <ul className="flex flex-col gap-2">
            {shared.map((list) => (
              <li key={list.id}>
                <Link
                  to="/lists/$listId"
                  params={{ listId: list.id }}
                  className="flex min-h-16 items-center gap-4 rounded-lg border bg-card p-4 transition-colors hover:bg-muted"
                >
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 break-words font-medium">
                      {list.name}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      from {list.ownerName ?? 'someone'} ·{' '}
                      {list.itemCount - list.notInterestedCount} items ·{' '}
                      {stageOf(list)}
                    </div>
                  </div>
                  {list.started && !list.done && !list.inPass && (
                    <Progress
                      value={list.progress}
                      className="w-16 shrink-0 sm:w-24"
                    />
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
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
