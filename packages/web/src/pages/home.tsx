import { Link } from '@tanstack/react-router';
import { FlaskConical, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { loadSampleLists } from '@/dev/samples';
import { progress } from '@/lib/insertion';
import { needsWork, useLists } from '@/lib/lists';

export function HomePage() {
  const lists = useLists();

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

      {lists.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
          No lists yet. Paste some items or upload a spreadsheet to start.
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {lists.map((list) => {
            const done = !needsWork(list);
            return (
              <li key={list.id}>
                <Link
                  to={done ? '/lists/$listId' : '/lists/$listId/rank'}
                  params={{ listId: list.id }}
                  className="flex items-center gap-4 rounded-lg border bg-card p-4 transition-colors hover:bg-muted"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{list.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {list.items.length - list.notInterested.length} items ·{' '}
                      {done ? 'ranked' : 'in progress'}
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

      {(import.meta.env.DEV || import.meta.env.VITE_SAMPLES === '1') && (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => loadSampleLists(lists)}
        >
          <FlaskConical /> Load sample lists
        </Button>
      )}
    </main>
  );
}
