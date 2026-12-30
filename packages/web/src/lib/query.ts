import { QueryClient } from '@tanstack/react-query';
import { ApiFailure } from './api';

/**
 * One cache for the whole app. A list is fetched once and then owned by the
 * app (ranking answers change it at once and are saved in the background), so
 * nothing refetches by itself: a refetch could overwrite answers not yet saved.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      // One quick retry for a hiccup; not for answers that won't change.
      retry: (count, error) =>
        count < 1 &&
        !(
          error instanceof ApiFailure &&
          error.status >= 400 &&
          error.status < 500
        ),
    },
  },
});

export const listsKey = ['lists'] as const;
/** Lists others invited this person to (filled by the same request as listsKey). */
export const sharedKey = ['shared'] as const;
export const listKey = (id: string) => ['list', id] as const;
export const meKey = ['me'] as const;

/**
 * Nobody exists for this browser until its first write (creating a list,
 * joining, asking to sign in), which makes it a guest. Call after such a
 * write: if `/me` last said there was no one, ask again.
 */
export async function noticeNewGuest() {
  if (queryClient.getQueryData(meKey)) return;
  // A read sent before the write would still say there is no one.
  await queryClient.cancelQueries({ queryKey: meKey });
  await queryClient.invalidateQueries({ queryKey: meKey });
}
