import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
} from '@tanstack/react-router';
import { ToastHost } from './components/toast-host';
import { HomePage } from './pages/home';
import { NewListPage } from './pages/new-list';
import { RankPage } from './pages/rank';
import { ResultsPage } from './pages/results';

const rootRoute = createRootRoute({
  component: () => (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <header className="flex h-14 shrink-0 items-center">
        <Link to="/" className="text-lg font-semibold tracking-tight">
          snap<span className="text-primary">sort</span>
        </Link>
      </header>
      <Outlet />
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

export const listRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lists/$listId',
  component: ResultsPage,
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
    listRoute,
    rankRoute,
  ]),
  defaultPreload: 'intent',
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
