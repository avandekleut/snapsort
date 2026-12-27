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
import { useMe } from './lib/me';
import { AccountPage } from './pages/account';
import { HomePage } from './pages/home';
import { JoinPage } from './pages/join';
import { ListPage } from './pages/list-page';
import { NewListPage } from './pages/new-list';
import { PrivacyPage } from './pages/privacy';
import { RankPage } from './pages/rank';

function AccountLink() {
  const me = useMe();
  return (
    <Link
      to="/account"
      className="ml-auto max-w-48 truncate text-sm text-muted-foreground hover:text-foreground"
    >
      {me.data?.email ?? 'Sign in'}
    </Link>
  );
}

/** A small privacy link under the home page (the ranking screens use the whole height). */
function HomeFooter() {
  const home = useRouterState({ select: (s) => s.location.pathname === '/' });
  if (!home) return null;
  return (
    <footer className="shrink-0 pt-6 text-center text-xs text-muted-foreground">
      <Link to="/privacy" className="underline">
        Privacy
      </Link>
    </footer>
  );
}

const rootRoute = createRootRoute({
  component: () => (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <header className="flex h-14 shrink-0 items-center">
        <Link to="/" className="text-lg font-semibold tracking-tight">
          snap<span className="text-primary">sort</span>
        </Link>
        <AccountLink />
      </header>
      <Outlet />
      <HomeFooter />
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
  path: '/join/$token',
  component: JoinPage,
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
    listRoute,
    itemsRoute,
    peopleRoute,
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
