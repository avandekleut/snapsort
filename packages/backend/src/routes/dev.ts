import { Hono } from 'hono';
import { requireList } from '../access';
import type { Deps } from '../deps';
import { createUser } from '../db/users';
import { getItemIds } from '../db/lists';
import {
  ensureLink,
  findInvite,
  joinWithInvite,
  listMembers,
} from '../db/members';
import { saveRanking } from '../db/ranking';
import {
  BATCH,
  makeTestState,
  popularityOf,
  seededRandom,
} from '../dev/test-people';
import { getUser } from '../db/users';
import { randomName } from '../names';
import { userOf, type SessionEnv } from '../session';

/**
 * Dev-only helpers. Mounted only when `deps.devTools` is on (the local entry
 * with a plain-http APP_URL); in production these paths are a plain 404.
 */
export function devRoutes(deps: Deps) {
  const { db } = deps;
  return new Hono<SessionEnv>().post('/:id/dev/test-people', async (c) => {
    const list = await requireList(db, c.req.param('id'), userOf(c), 'edit');
    const [itemIdSet, members, link, owner] = await Promise.all([
      getItemIds(db, list.id),
      listMembers(db, list.id),
      ensureLink(db, list.id),
      getUser(db, list.ownerId),
    ]);
    const itemIds = [...itemIdSet].sort();

    // They join through the list's own link.
    const invite = await findInvite(db, link.token);
    if (!invite) throw new Error('Invite link not found');

    // Each batch has its own seed (list and how many people it already has), so
    // it is reproducible for a given list history; a new call adds a new batch.
    const random = seededRandom(`${list.id}:${members.length}`);
    const popularity = popularityOf(itemIds, random);
    const taken = new Set([
      ...members.map((m) => m.name),
      ...(owner?.name ? [owner.name] : []),
    ]);
    const added: { userId: string; name: string; kind: string }[] = [];
    let partway = 0;
    for (const kind of BATCH) {
      const user = await createUser(db);
      const name = randomName(taken);
      taken.add(name);
      const joined = await joinWithInvite(db, invite, user.id, name);
      if (joined !== 'joined') continue;
      const state = makeTestState(
        kind,
        itemIds,
        popularity,
        list.settings.offerNarrowDown,
        random,
        kind === 'partway' ? partway++ : 0,
      );
      if (state) await saveRanking(db, list.id, user.id, 0, state);
      added.push({ userId: user.id, name, kind });
    }
    return c.json({ added }, 201);
  });
}
