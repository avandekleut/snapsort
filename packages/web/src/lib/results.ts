import { useQuery } from '@tanstack/react-query';
import type { DraftLock, MyResults, OwnerResults } from 'shared';
import { api, failure } from './api';
import { queryClient } from './query';

const ownerKey = (listId: string) => ['results', listId] as const;
const mineKey = (listId: string) => ['my-results', listId] as const;

/** Results come from the server every time: others keep ranking, and sharing can change. */
export function useOwnerResults(listId: string) {
  return useQuery({
    queryKey: ownerKey(listId),
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<OwnerResults> => {
      const res = await api.lists[':id'].results.$get({
        param: { id: listId },
      });
      if (!res.ok) throw await failure(res);
      return res.json();
    },
  });
}

/** What this person may see of the latest run (nothing until the owner shares). */
export function useMyResults(listId: string, enabled = true) {
  return useQuery({
    queryKey: mineKey(listId),
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<MyResults> => {
      const res = await api.lists[':id']['my-results'].$get({
        param: { id: listId },
      });
      if (!res.ok) throw await failure(res);
      return res.json();
    },
  });
}

/** Shows a changed run to the owner, and refreshes what participants may see. */
function show(listId: string, results: OwnerResults) {
  queryClient.setQueryData(ownerKey(listId), results);
  void queryClient.invalidateQueries({ queryKey: mineKey(listId) });
}

/**
 * Runs the draft with the list's saved settings and shows the new result.
 * Returns the locks the new run had to drop (they no longer fit).
 */
export async function runDraft(listId: string) {
  const res = await api.lists[':id'].results.run.$post({
    param: { id: listId },
  });
  if (!res.ok) throw await failure(res);
  const results = await res.json();
  show(listId, results);
  return results.dropped;
}

/** Replaces the locks; the server reruns the stored snapshot around them. */
export async function setLocks(listId: string, locks: DraftLock[]) {
  const res = await api.lists[':id'].results.locks.$put({
    param: { id: listId },
    json: { locks },
  });
  if (!res.ok) throw await failure(res);
  show(listId, await res.json());
}

/** Gives the leftovers out as a last resort. */
export async function handOutLeftovers(listId: string) {
  const res = await api.lists[':id'].results['hand-out'].$post({
    param: { id: listId },
  });
  if (!res.ok) throw await failure(res);
  show(listId, await res.json());
}

/** After the owner changes who may see results. */
export const refreshMyResults = (listId: string) =>
  queryClient.invalidateQueries({ queryKey: mineKey(listId) });
