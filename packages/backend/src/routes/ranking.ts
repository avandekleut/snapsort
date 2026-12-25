import { Hono } from 'hono';
import {
  reconcileRankingState,
  saveRankingSchema,
  validateRankingState,
  type Ranking,
} from 'shared';
import { requireList } from '../access';
import type { Deps } from '../deps';
import { getItemIds } from '../db/lists';
import { getRanking, saveRanking } from '../db/ranking';
import { ApiError } from '../errors';
import { validate } from '../http';
import type { SessionEnv } from '../session';

/** The person's saved state, brought in line with the list's items as they are now. */
async function currentRanking(
  deps: Deps,
  listId: string,
  userId: string,
): Promise<{ ranking: Ranking; itemIds: Set<string> }> {
  const [row, itemIds] = await Promise.all([
    getRanking(deps.db, listId, userId),
    getItemIds(deps.db, listId),
  ]);
  if (!row) {
    return {
      itemIds,
      ranking: {
        version: 0,
        state: null,
        unplacedItemIds: [...itemIds],
        updatedAt: null,
      },
    };
  }
  const { state, unplacedItemIds } = reconcileRankingState(row.state, itemIds);
  return {
    itemIds,
    ranking: {
      version: row.version,
      state,
      unplacedItemIds,
      updatedAt: row.updatedAt,
    },
  };
}

export function rankingRoutes(deps: Deps) {
  return new Hono<SessionEnv>()
    .get('/:id/ranking', async (c) => {
      const userId = c.get('userId');
      const list = await requireList(
        deps.db,
        c.req.param('id'),
        userId,
        'rank',
      );
      return c.json({
        ranking: (await currentRanking(deps, list.id, userId)).ranking,
      });
    })
    .put('/:id/ranking', validate('json', saveRankingSchema), async (c) => {
      const userId = c.get('userId');
      const list = await requireList(
        deps.db,
        c.req.param('id'),
        userId,
        'rank',
      );
      const { expectedVersion, state } = c.req.valid('json');
      const itemIds = await getItemIds(deps.db, list.id);
      const problem = validateRankingState(state, itemIds);
      if (problem) throw new ApiError(422, 'invalid_state', problem);
      const saved = await saveRanking(
        deps.db,
        list.id,
        userId,
        expectedVersion,
        state,
      );
      if (!saved) {
        // Another tab or device saved first: send the winner back so the client can reload.
        const { ranking } = await currentRanking(deps, list.id, userId);
        return c.json(
          {
            error: {
              code: 'version_conflict' as const,
              message: 'The ranking was changed somewhere else',
            },
            current: ranking,
          },
          409,
        );
      }
      return c.json(
        { version: saved.version, updatedAt: saved.updatedAt },
        200,
      );
    });
}
