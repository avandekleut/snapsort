import { createHmac } from 'node:crypto';
import type { InviteCandidate, List } from 'shared';
import type { Db } from './client';
import {
  addressHash,
  listEmailInvites,
  listGone,
  listMembers,
} from './members';
import { listsOwnedBy } from './lists';
import { getUser } from './users';

/**
 * An opaque id for "this person, from that list, for inviting to this list".
 * Keyed by the server secret, so it can't be made up, and it says nothing
 * about the person. The invite endpoint rebuilds the candidates and matches.
 */
function candidateId(
  secret: string,
  ownerId: string,
  targetListId: string,
  sourceListId: string,
  userId: string,
): string {
  return createHmac('sha256', secret)
    .update(`candidate:${ownerId}:${targetListId}:${sourceListId}:${userId}`)
    .digest('base64url')
    .slice(0, 32);
}

export interface Candidate extends InviteCandidate {
  userId: string;
  /** Where the invite email goes. Never leaves the server. */
  address: string;
}

/**
 * People from the owner's other lists who could be invited to `target`:
 * confirmed email, not the owner, not already a member, with a pending
 * invite, or removed from `target`, and not opted out of emails on any of the
 * owner's lists. Newest list first. A person on several lists appears under
 * each. `email` is set only where the owner invited that address by email.
 */
export async function inviteCandidates(
  db: Db,
  secret: string,
  target: List,
): Promise<Candidate[]> {
  const ownerId = target.ownerId;
  const all = (await listsOwnedBy(db, ownerId)).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  const others = all.filter((l) => l.id !== target.id);
  if (!others.length) return [];

  const [targetMembers, targetInvites, targetGone] = await Promise.all([
    listMembers(db, target.id),
    listEmailInvites(db, target.id),
    listGone(db, target.id),
  ]);
  const unavailable = new Set<string>([
    ownerId,
    ...targetMembers.map((m) => m.userId),
    ...[...targetGone].filter(([, how]) => how === 'removed').map(([u]) => u),
  ]);
  const pendingHashes = new Set(
    targetInvites.filter((i) => !i.joinedAt).map((i) => i.hash),
  );

  // Opted out of emails on any of the owner's lists (this one included).
  const memberLists = await Promise.all(
    all.map(async (l) =>
      l.id === target.id ? targetMembers : listMembers(db, l.id),
    ),
  );
  const optedOut = new Set<string>();
  for (const members of memberLists)
    for (const m of members) if (m.mailOptOut) optedOut.add(m.userId);

  const emails = new Map<string, string | null>();
  const emailOf = async (userId: string) => {
    if (!emails.has(userId))
      emails.set(userId, (await getUser(db, userId))?.email ?? null);
    return emails.get(userId)!;
  };

  const out: Candidate[] = [];
  for (const source of others) {
    const members = memberLists[all.indexOf(source)]!;
    for (const m of members) {
      if (unavailable.has(m.userId) || optedOut.has(m.userId)) continue;
      const address = await emailOf(m.userId);
      if (!address || pendingHashes.has(addressHash(address))) continue;
      out.push({
        id: candidateId(secret, ownerId, target.id, source.id, m.userId),
        name: m.name,
        email:
          m.joinedVia.type === 'email' && m.joinedVia.address
            ? m.joinedVia.address
            : null,
        listId: source.id,
        listName: source.name,
        userId: m.userId,
        address,
      });
    }
  }
  return out;
}

/** The addresses the owner typed into an email invite on any of their lists. */
export async function typedAddresses(
  db: Db,
  ownerId: string,
): Promise<string[]> {
  const lists = await listsOwnedBy(db, ownerId);
  const rows = await Promise.all(lists.map((l) => listEmailInvites(db, l.id)));
  return [
    ...new Set(
      rows
        .flat()
        .filter((i) => !i.byName)
        .map((i) => i.address),
    ),
  ].sort();
}
