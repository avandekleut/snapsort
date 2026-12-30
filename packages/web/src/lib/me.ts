import { useQuery } from '@tanstack/react-query';
import { api, failure } from './api';
import { resetSession, saveAll } from './lists';
import { meKey, noticeNewGuest, queryClient } from './query';
import { showNote } from './toast';

/**
 * Who this browser is signed in as: null before it has made anything, and a
 * guest (no email) after that.
 */
export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: async () => {
      const res = await api.me.$get();
      if (!res.ok) throw await failure(res);
      return (await res.json()).user;
    },
    // Sign-in can finish in another tab (the link in the email), so look again on return.
    // "No one" goes stale at once: another tab may have made the guest since.
    staleTime: (query) => (query.state.data === null ? 0 : 30_000),
    refetchOnWindowFocus: true,
  });
}

/** Ask for a sign-in email. */
export async function requestSignIn(email: string) {
  const res = await api.auth.email.$post({ json: { email } });
  if (!res.ok) throw await failure(res);
  await noticeNewGuest();
}

/** Sign in with the 8-digit code from the email. Lists now belong to whoever signed in. */
export async function signInWithCode(code: string) {
  await saveAll();
  const res = await api.auth.code.$post({ json: { code } });
  if (!res.ok) throw await failure(res);
  const { merged } = await res.json();
  afterIdentityChange();
  noteMerge(merged);
}

/** Tell the person what came over from this device's anonymous user, if anything. */
export function noteMerge(merged: { lists: number; left: number }) {
  const s = (n: number) => `${n} ${n === 1 ? 'list' : 'lists'}`;
  if (merged.lists > 0)
    showNote(
      merged.left > 0
        ? `Added ${s(merged.lists)} from this device. ${s(merged.left)} didn’t fit under the limit of 100`
        : `Added ${s(merged.lists)} from this device`,
    );
  else if (merged.left > 0)
    showNote(
      `${s(merged.left)} from this device didn’t fit under the limit of 100`,
    );
}

export async function signOut() {
  await saveAll();
  const res = await api.auth.signout.$post();
  if (!res.ok) throw await failure(res);
  afterIdentityChange();
}

/** Everything held here belongs to the old identity: drop it and load again. */
function afterIdentityChange() {
  resetSession();
  void queryClient.invalidateQueries({ queryKey: meKey });
}

/**
 * Deletes the account and everything it owns, for good. Pending saves go out
 * first so none arrives after the account is gone.
 */
export async function deleteAccount() {
  await saveAll();
  const res = await api.me.$delete();
  if (!res.ok) throw await failure(res);
  afterIdentityChange();
}
