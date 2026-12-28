import { useQuery } from '@tanstack/react-query';
import type { DraftLock, MyResults, OwnerResults } from 'shared';
import { api, failure } from './api';
import { whenSaved } from './lists';
import { listKey, queryClient } from './query';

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

/** Gives the leftovers out as a last resort. Returns the new result. */
export async function handOutLeftovers(listId: string) {
  const res = await api.lists[':id'].results['hand-out'].$post({
    param: { id: listId },
  });
  if (!res.ok) throw await failure(res);
  const results = await res.json();
  show(listId, results);
  return results;
}

/**
 * Raises items per person and continues the same rounds. The server also
 * changes the list's items-per-person setting, so the list is read again.
 */
export async function handOutMore(listId: string, upTo: number | 'all') {
  const res = await api.lists[':id'].results['hand-out-more'].$post({
    param: { id: listId },
    json: { upTo },
  });
  if (!res.ok) throw await failure(res);
  const results = await res.json();
  show(listId, results);
  void queryClient.invalidateQueries({ queryKey: listKey(listId) });
  return results;
}

/** Removes the newest hand-out: the result goes back to what it was before it. */
export async function removeStep(listId: string, stepId: string) {
  const res = await api.lists[':id'].results.steps[':stepId'].$delete({
    param: { id: listId, stepId },
  });
  if (!res.ok) throw await failure(res);
  show(listId, await res.json());
  void queryClient.invalidateQueries({ queryKey: listKey(listId) });
}

/** Settles a tie at the cut-off: the owner picks, a random draw, or include all. */
export async function settleTie(
  listId: string,
  body: { how: 'picked' | 'random' | 'all'; itemIds?: string[] },
) {
  const res = await api.lists[':id'].results.tie.$put({
    param: { id: listId },
    json: body,
  });
  if (!res.ok) throw await failure(res);
  show(listId, await res.json());
}

/** Reopens a settled tie. */
export async function reopenTie(listId: string) {
  const res = await api.lists[':id'].results.tie.$delete({
    param: { id: listId },
  });
  if (!res.ok) throw await failure(res);
  show(listId, await res.json());
}

/** Once a changed mode is saved, the server may have replaced the run: read results again. */
export function afterModeSaved(listId: string) {
  void whenSaved(listId).then(() => {
    void queryClient.invalidateQueries({ queryKey: ownerKey(listId) });
    void queryClient.invalidateQueries({ queryKey: mineKey(listId) });
  });
}

/** After the owner changes who may see results. */
export const refreshMyResults = (listId: string) =>
  queryClient.invalidateQueries({ queryKey: mineKey(listId) });
