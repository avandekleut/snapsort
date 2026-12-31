import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  redirect,
  useRouterState,
} from '@tanstack/react-router';
import { ToastHost } from './components/toast-host';
import { UserMenu } from './components/user-menu';
import { AccountPage } from './pages/account';
import { HomePage } from './pages/home';
import { JoinPage } from './pages/join';
import { ListPage } from './pages/list-page';
import { NewListPage } from './pages/new-list';
import { PrivacyPage } from './pages/privacy';
import { RankPage } from './pages/rank';
import { SOURCE_URL } from '@/lib/source-url';

/**
 * A small privacy link at the foot of the pages strangers land on (home, a
 * join link, sign-in), so it can be read before giving an email or joining.
 * Elsewhere it is in the account menu. The source link sits beside it.
 */
function Footer() {
  const shown = useRouterState({
    select: (s) =>
      /^\/(j\/[^/]+|join\/[^/]+|account)?\/?$/.test(s.location.pathname),
  });
  if (!shown) return null;
  return (
    <footer className="mt-auto flex shrink-0 justify-center gap-4 pt-10 text-xs text-muted-foreground">
      <Link to="/privacy" className="hover:text-foreground hover:underline">
        Privacy
      </Link>
      <a
        href={SOURCE_URL}
        target="_blank"
        rel="noreferrer"
        className="hover:text-foreground hover:underline"
      >
        Source on GitHub
      </a>
    </footer>
  );
}

const rootRoute = createRootRoute({
  component: () => (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <header className="flex h-14 shrink-0 items-center">
        <Link
          to="/"
          className="flex items-center gap-2 text-lg font-semibold tracking-tight"
        >
          <img
            src="/favicon.svg"
            alt=""
            aria-hidden="true"
            className="size-6"
          />
          <span>
            snap<span className="text-primary">sort</span>
          </span>
        </Link>
        <UserMenu />
      </header>
      <Outlet />
      <Footer />
      <ToastHost />
    </div>
  ),
  notFoundComponent: () => (
    <p className="py-10 text-muted-foreground">Nothing here.</p>
  ),
});

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomePage,
});

const newListRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/new',
  component: NewListPage,
});

const accountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/account',
  component: AccountPage,
});

const privacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy',
  component: PrivacyPage,
});

export const joinRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/j/$token',
  component: JoinPage,
});

/** Links sent before `/j/` keep working. */
const oldJoinRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/join/$token',
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/j/$token', params, replace: true });
  },
});

const listRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lists/$listId',
  component: () => <ListPage tab="ranking" />,
});

const itemsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lists/$listId/items',
  component: () => <ListPage tab="items" />,
});

const peopleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lists/$listId/people',
  component: () => <ListPage tab="people" />,
});

const resultsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lists/$listId/results',
  component: () => <ListPage tab="results" />,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lists/$listId/settings',
  component: () => <ListPage tab="settings" />,
});

/** The old edit screen is now the Items tab. */
const editRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lists/$listId/edit',
  beforeLoad: ({ params }) => {
    throw redirect({
      to: '/lists/$listId/items',
      params: { listId: params.listId },
      replace: true,
    });
  },
});

export const rankRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lists/$listId/rank',
  component: RankPage,
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    homeRoute,
    newListRoute,
    accountRoute,
    privacyRoute,
    joinRoute,
    oldJoinRoute,
    listRoute,
    itemsRoute,
    peopleRoute,
    resultsRoute,
    settingsRoute,
    editRoute,
    rankRoute,
  ]),
  defaultPreload: 'intent',
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
