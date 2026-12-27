import { Link } from '@tanstack/react-router';
import { cn } from '@/lib/utils';

/** `settings` is a page of its own (the gear), with no tab marked. */
export type ListTab = 'ranking' | 'items' | 'people' | 'results' | 'settings';

const TABS = [
  { tab: 'ranking', to: '/lists/$listId', label: 'Ranking' },
  { tab: 'items', to: '/lists/$listId/items', label: 'Items' },
  { tab: 'people', to: '/lists/$listId/people', label: 'People' },
  { tab: 'results', to: '/lists/$listId/results', label: 'Results' },
] as const;

/**
 * The owner's tabs under the list name: four equal columns with an underline
 * on the current one, so they fit a 320px phone without scrolling. Each tab is
 * a route, so back and reload keep it.
 */
export function ListTabs({ listId, tab }: { listId: string; tab: ListTab }) {
  return (
    <nav
      aria-label="List sections"
      className="sticky top-0 z-10 -mx-4 grid grid-cols-4 border-b bg-background/95 px-4 backdrop-blur"
    >
      {TABS.map((t) => (
        <Link
          key={t.tab}
          to={t.to}
          params={{ listId }}
          replace
          aria-current={t.tab === tab ? 'page' : undefined}
          className={cn(
            '-mb-px flex h-11 items-center justify-center border-b-2 px-1 text-sm font-medium whitespace-nowrap',
            t.tab === tab
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
