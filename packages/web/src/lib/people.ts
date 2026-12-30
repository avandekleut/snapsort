import { useMutation, useQuery } from '@tanstack/react-query';
import type {
  CreateInviteLink,
  EmailInviteResult,
  InviteCandidate,
  JoinPreview,
  Membership,
  People,
} from 'shared';
import { invitePath } from 'shared';
import { api, failure, request } from './api';
import { noticeNewGuest, queryClient } from './query';

/** Everything here talks to the server directly: who is in a list is not kept offline. */
const peopleKey = (listId: string) => ['people', listId] as const;
const membershipKey = (listId: string) => ['membership', listId] as const;
export const previewKey = (token: string) => ['join', token] as const;

/** People's progress changes when items are added or removed. */
export const refreshPeople = (listId: string) =>
  queryClient.invalidateQueries({ queryKey: peopleKey(listId) });

const refresh = (listId: string) =>
  queryClient.invalidateQueries({ queryKey: peopleKey(listId) });

/** The owner's view: members with progress, links and email invites. */
export function usePeople(listId: string, enabled = true) {
  return useQuery({
    queryKey: peopleKey(listId),
    enabled,
    queryFn: async (): Promise<People> => {
      const res = await api.lists[':id'].people.$get({ param: { id: listId } });
      if (!res.ok) throw await failure(res);
      return res.json();
    },
    // Others keep ranking while this is open.
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

/** Whether the person is the owner or a member (and their name in the list). */
export function useMembership(listId: string) {
  return useQuery({
    queryKey: membershipKey(listId),
    queryFn: async (): Promise<Membership> => {
      const res = await api.lists[':id'].membership.$get({
        param: { id: listId },
      });
      if (!res.ok) throw await failure(res);
      return res.json();
    },
  });
}

export async function setMyName(listId: string, name: string) {
  const res = await api.lists[':id'].membership.$patch({
    param: { id: listId },
    json: { name },
  });
  if (!res.ok) throw await failure(res);
  void queryClient.invalidateQueries({ queryKey: membershipKey(listId) });
}

/** The account-wide name (shown as the owner's name in invites). */
export async function setAccountName(name: string | null) {
  const res = await api.me.$patch({ json: { name } });
  if (!res.ok) throw await failure(res);
  await noticeNewGuest();
}

export function useCreateLink(listId: string) {
  return useMutation({
    mutationFn: async (json: CreateInviteLink) => {
      const res = await api.lists[':id']['invite-links'].$post({
        param: { id: listId },
        json,
      });
      if (!res.ok) throw await failure(res);
      return (await res.json()).link;
    },
    onSuccess: () => refresh(listId),
  });
}

/** Sets a link's name; an empty one clears it. */
export async function renameLink(
  listId: string,
  linkId: string,
  label: string,
) {
  const res = await api.lists[':id']['invite-links'][':linkId'].$patch({
    param: { id: listId, linkId },
    json: { label },
  });
  if (!res.ok) throw await failure(res);
  await refresh(listId);
}

/** Deletes a link: it stops working; people who joined through it stay. */
export async function deleteLink(listId: string, linkId: string) {
  const res = await api.lists[':id']['invite-links'][':linkId'].$delete({
    param: { id: listId, linkId },
  });
  if (!res.ok) throw await failure(res);
  await refresh(listId);
}

export async function removeLinkMembers(listId: string, linkId: string) {
  const res = await api.lists[':id']['invite-links'][':linkId'][
    'remove-members'
  ].$post({ param: { id: listId, linkId } });
  if (!res.ok) throw await failure(res);
  await refresh(listId);
  return (await res.json()).removed;
}

/** People from the owner's other lists who could be invited here (ids are opaque). */
export function useInviteCandidates(listId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['invite-candidates', listId] as const,
    enabled,
    staleTime: 0,
    queryFn: async (): Promise<InviteCandidate[]> => {
      const res = await api.lists[':id']['invite-candidates'].$get({
        param: { id: listId },
      });
      if (!res.ok) throw await failure(res);
      return (await res.json()).candidates;
    },
  });
}

/** Addresses the owner typed into the email box before. */
export function useTypedAddresses(listId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['invite-addresses', listId] as const,
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<string[]> => {
      const res = await api.lists[':id']['invite-addresses'].$get({
        param: { id: listId },
      });
      if (!res.ok) throw await failure(res);
      return (await res.json()).addresses;
    },
  });
}

export async function sendEmailInvites(
  listId: string,
  who: { emails?: string[]; people?: string[] },
): Promise<EmailInviteResult[]> {
  const res = await api.lists[':id']['email-invites'].$post({
    param: { id: listId },
    json: who,
  });
  if (!res.ok) throw await failure(res);
  await refresh(listId);
  void queryClient.invalidateQueries({
    queryKey: ['invite-candidates', listId],
  });
  void queryClient.invalidateQueries({ queryKey: ['invite-addresses'] });
  return (await res.json()).results;
}

export async function renameMember(
  listId: string,
  userId: string,
  name: string,
) {
  const res = await api.lists[':id'].members[':userId'].$patch({
    param: { id: listId, userId },
    json: { name },
  });
  if (!res.ok) throw await failure(res);
  await refresh(listId);
}

export async function removeMember(listId: string, userId: string) {
  const res = await api.lists[':id'].members[':userId'].$delete({
    param: { id: listId, userId },
  });
  if (!res.ok) throw await failure(res);
  await refresh(listId);
}

/** Asks everyone (the owner too) to place this item again. */
export async function rerankForEveryone(listId: string, itemId: string) {
  const res = await api.lists[':id'].items[':itemId'].rerank.$post({
    param: { id: listId, itemId },
  });
  if (!res.ok) throw await failure(res);
  await refresh(listId);
  return (await res.json()).changed;
}

/** What an invite link opens to. Always read fresh: it changes when the owner turns it off. */
export function useJoinPreview(token: string) {
  return useQuery({
    queryKey: previewKey(token),
    staleTime: 0,
    queryFn: async (): Promise<JoinPreview> => {
      const res = await api.join[':token'].$get({ param: { token } });
      if (!res.ok) throw await failure(res);
      return res.json();
    },
  });
}

/** Joins the list. The caller moves on to the list itself. */
export async function joinList(token: string) {
  const res = await api.join[':token'].$post({ param: { token } });
  if (!res.ok) throw await failure(res);
  await noticeNewGuest();
  void queryClient.invalidateQueries({ queryKey: ['lists'] });
  return (await res.json()).listId;
}

/** The link people open (the same origin as the app). */
export const joinUrl = (token: string) =>
  `${location.origin}${invitePath(token)}`;

/**
 * Dev only (the server 404s in production): adds about eight made-up people
 * with mixed progress, then refreshes the people list.
 */
export async function addTestPeople(listId: string) {
  const res = await request(`/api/lists/${listId}/dev/test-people`, {
    method: 'POST',
  });
  if (!res.ok) throw await failure(res);
  await refresh(listId);
}

/** Sends a pending invite again, with a fresh link. Counts against the daily limit. */
export async function resendInvite(listId: string, inviteId: string) {
  const res = await request(
    `/api/lists/${listId}/email-invites/${inviteId}/resend`,
    { method: 'POST' },
  );
  if (!res.ok) throw await failure(res);
  await refresh(listId);
}

/** Cancels a pending invite: its link stops working. */
export async function cancelInvite(listId: string, inviteId: string) {
  const res = await request(`/api/lists/${listId}/email-invites/${inviteId}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw await failure(res);
  await refresh(listId);
}
