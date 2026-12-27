import { useQuery } from '@tanstack/react-query';
import type { MyResults, OwnerResults } from 'shared';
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

/** Runs the draft with the list's saved settings and shows the new result. */
export async function runDraft(listId: string) {
  const res = await api.lists[':id'].results.run.$post({
    param: { id: listId },
  });
  if (!res.ok) throw await failure(res);
  queryClient.setQueryData(ownerKey(listId), await res.json());
  void queryClient.invalidateQueries({ queryKey: mineKey(listId) });
}

/** After the owner changes who may see results. */
export const refreshMyResults = (listId: string) =>
  queryClient.invalidateQueries({ queryKey: mineKey(listId) });
