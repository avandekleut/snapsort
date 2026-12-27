import { Link, Navigate, useParams } from '@tanstack/react-router';
import { ChevronLeft, Settings } from 'lucide-react';
import { LoadGate } from '@/components/load-gate';
import { ListTabs, type ListTab } from '@/components/list-tabs';
import { PeopleSection } from '@/components/people-section';
import { useListState } from '@/lib/lists';
import { useMe } from '@/lib/me';
import { cn } from '@/lib/utils';
import { ItemsTab } from './items-tab';
import { RankingTab } from './ranking-tab';
import { ResultsTab } from './results-tab';
import { SettingsTab } from './settings-tab';

/**
 * One page for a list: its name, and for the owner four tabs (Ranking, Items,
 * People, Results), each its own route. Anyone else sees just the Ranking tab.
 */
export function ListPage({ tab }: { tab: ListTab }) {
  const { listId = '' } = useParams({ strict: false });
  const { list, status, retry } = useListState(listId);
  const me = useMe();

  if (!list) return <LoadGate status={status} retry={retry} />;
  const owner = me.data?.id === list.ownerId;
  // Wait for /me before deciding who this is on an owner tab.
  if (tab !== 'ranking') {
    if (me.isError || (me.data && !owner))
      return <Navigate to="/lists/$listId" params={{ listId }} replace />;
    if (!me.data)
      return (
        <main className="py-16 text-center text-sm text-muted-foreground">
          Loading…
        </main>
      );
  }

  return (
    <main className="flex flex-col gap-5 pb-4">
      <div className="flex flex-col">
        <Link
          to="/"
          className="-ml-2 inline-flex h-11 items-center gap-1 self-start rounded-md px-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
          Your lists
        </Link>
        <div className="flex items-center gap-1">
          <h1 className="min-w-0 flex-1 truncate text-2xl font-semibold tracking-tight">
            {list.name}
          </h1>
          {owner && (
            <Link
              to="/lists/$listId/settings"
              params={{ listId: list.id }}
              aria-label="List settings"
              aria-current={tab === 'settings' ? 'page' : undefined}
              className={cn(
                '-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground',
                tab === 'settings' && 'bg-muted text-foreground',
              )}
            >
              <Settings className="size-5" />
            </Link>
          )}
        </div>
      </div>
      {owner && <ListTabs listId={list.id} tab={tab} />}
      {tab === 'ranking' && <RankingTab list={list} isOwner={owner} />}
      {tab === 'items' && <ItemsTab list={list} />}
      {tab === 'people' && <PeopleSection list={list} />}
      {tab === 'results' && <ResultsTab list={list} />}
      {tab === 'settings' && <SettingsTab list={list} />}
    </main>
  );
}
