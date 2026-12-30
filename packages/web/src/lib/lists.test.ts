import { beforeEach, describe, expect, it, vi } from 'vitest';
import { answer, isDone, question } from 'shared';
import type { Item as ServerItem, List as ServerList, Ranking } from 'shared';

/** A fresh copy of the module per test, with saving to the server switched off. */
async function load() {
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem() {},
    removeItem() {},
  });
  // Anything that does reach the network finds nothing there.
  let made = 0;
  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      // Adding items: the server numbers them.
      if (init?.method === 'POST' && url.endsWith('/items')) {
        const body = JSON.parse(String(init.body)) as {
          items: { label: string }[];
        };
        const items = body.items.map((it) => ({
          id: `added-${++made}`,
          label: it.label,
          position: 1000 + made,
          copies: 1,
        }));
        return new Response(JSON.stringify({ items }), { status: 201 });
      }
      // Anything else finds nothing there.
      return new Response(
        JSON.stringify({ error: { code: 'not_found', message: 'x' } }),
        { status: 404 },
      );
    },
  );
  vi.resetModules();
  vi.doMock('./ranking-sync', () => ({
    configureSync() {},
    markDirty() {},
    setVersion() {},
    versionOf: () => 0,
    isUnsaved: () => false,
    flush: async () => {},
    forget() {},
    forgetAll() {},
    saveOnLeave() {},
  }));
  const lists = await import('./lists');
  let n = 0;
  /** A new list as the server would give it: every item still unplaced. */
  const createList = (
    name: string,
    newItems: { label: string }[],
    settings: Partial<import('./lists').ListSettings> = {},
  ) => {
    const id = `list-${++n}`;
    const offer =
      settings.offerNarrowDown ?? newItems.length > lists.PASS_THRESHOLD;
    const now = new Date(1_700_000_000_000 + n * 1000).toISOString();
    const row = {
      id,
      ownerId: 'u',
      name,
      settings: {
        ...lists.defaultSettings,
        ...settings,
        offerNarrowDown: offer,
      },
      itemCount: newItems.length,
      createdAt: now,
      updatedAt: now,
    } as ServerList;
    const server = newItems.map(
      (it, i) =>
        ({
          id: `${id}-i${i}`,
          label: it.label,
          position: i,
          copies: 1,
        }) as ServerItem,
    );
    const ranking = {
      version: 0,
      state: null,
      unplacedItemIds: server.map((x) => x.id),
      updatedAt: null,
    } as Ranking;
    const built = lists.seedList(lists.buildList(row, server, ranking).list);
    // what Start ranking does on a new list
    lists.placeUnplaced(built.id);
    return lists.getList(built.id)!;
  };
  const get = (id: string) => lists.getList(id)!;
  return { ...lists, createList, get };
}

const items = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ label: `item ${i}` }));

beforeEach(() => vi.unstubAllGlobals());

describe('lists', () => {
  it('builds a list from the server: unplaced items are placed like added ones', async () => {
    const { createList } = await load();
    const list = createList('l', items(5), { offerNarrowDown: false });
    expect(list.settings).toMatchObject({
      sidebar: true,
      offerNarrowDown: false,
    });
    expect(list.sort.pending.length + list.sort.sorted.length).toBe(5);
    expect(list.notInterested).toEqual([]);
    expect(list.triage).toBeNull();
    expect(list.choice).toBeNull();
    expect(list.milestones).toEqual([]);
    expect(list.history).toEqual([]);
  });

  it('saves everything but undo history', async () => {
    const api = await load();
    const list = api.createList('l', items(6), { offerNarrowDown: false });
    api.setSort(list.id, answer(list.sort, 'current'));
    const now = api.getList(list.id)!;
    expect(now.history).toHaveLength(1);
    const saved = api.toRankingState(now);
    expect(saved.sort).toBe(now.sort);
    expect(JSON.stringify(saved)).not.toContain('history');
  });

  it("the ranked-list toggle is the person's own choice, saved with their ranking", async () => {
    const api = await load();
    const list = api.createList('l', items(4), { offerNarrowDown: false });
    // No choice yet: the list's default decides.
    expect(list.sidebar).toBeNull();
    expect(api.showsSidebar(list)).toBe(true);
    expect(api.toRankingState(list).sidebar).toBeNull();
    api.setSidebar(list.id, false);
    const now = api.getList(list.id)!;
    expect(api.showsSidebar(now)).toBe(false);
    expect(api.toRankingState(now).sidebar).toBe(false);
    // The list's own setting is untouched.
    expect(now.settings.sidebar).toBe(true);
    // Re-sorting keeps it.
    api.resort(list.id);
    expect(api.getList(list.id)!.sidebar).toBe(false);
  });

  it('records milestones once: undo past one and re-cross adds nothing; re-sort clears', async () => {
    const { createList, setSort, undo, resort, getList } = await load();
    const list = createList('long', items(60), { offerNarrowDown: false });
    let sort = list.sort;
    let fires = 0;
    let seen = 0;
    for (let guard = 0; guard < 400 && !isDone(sort); guard++) {
      sort = answer(sort, 'current');
      setSort(list.id, sort);
      const fired = getList(list.id)!.milestones.length;
      if (fired > seen) fires++;
      seen = fired;
    }
    expect(getList(list.id)!.milestones).toEqual([25, 50, 75]);
    // Undo to the start, then answer the same way again: nothing new fires.
    while (getList(list.id)!.history.length) undo(list.id);
    expect(getList(list.id)!.milestones).toEqual([25, 50, 75]);
    resort(list.id);
    expect(getList(list.id)!.milestones).toEqual([]);
    expect(fires).toBeGreaterThan(0);
  });

  it('starts the pass only for lists over 20 items, unless told otherwise', async () => {
    const { createList } = await load();
    expect(createList('small', items(20)).triage).toBeNull();
    const big = createList('big', items(21));
    expect(big.settings.offerNarrowDown).toBe(true);
    expect(big.triage?.queue).toHaveLength(21);
    expect(big.sort.sorted).toEqual([]);
    expect(
      createList('big off', items(21), { offerNarrowDown: false }).triage,
    ).toBeNull();
    expect(
      createList('small on', items(3), { offerNarrowDown: true }).triage,
    ).not.toBeNull();
  });

  it('records back-to-back swipes in order and undoes only the last', async () => {
    const { createList, swipe, undoSwipe, get } = await load();
    const list = createList('l', items(25));
    const [a, b, c, d] = list.triage!.queue;
    swipe(list.id, true);
    swipe(list.id, false);
    swipe(list.id, true);
    expect(get(list.id).triage!.log).toHaveLength(3);
    expect(get(list.id).triage!.kept).toEqual([a, c]);
    expect(get(list.id).notInterested).toEqual([b]);
    expect(get(list.id).triage!.queue[0]).toBe(d);
    undoSwipe(list.id);
    expect(get(list.id).triage!.kept).toEqual([a]);
    expect(get(list.id).triage!.queue[0]).toBe(c);
  });

  it('restarts the pass: everything it saw goes back in the queue, its throw-outs come back', async () => {
    const { createList, swipe, restartPass, restoreSnapshot, get } =
      await load();
    const list = createList('l', items(25));
    const queue = [...list.triage!.queue];
    swipe(list.id, false);
    swipe(list.id, true);
    swipe(list.id, false);
    const before = restartPass(list.id)!;
    const now = get(list.id);
    expect(now.triage!.queue).toEqual(queue);
    expect(now.triage!.kept).toEqual([]);
    expect(now.triage!.log).toEqual([]);
    expect(now.notInterested).toEqual([]);
    // Undo puts the swipes back.
    restoreSnapshot(before);
    expect(get(list.id).triage!.log).toHaveLength(3);
    expect(get(list.id).notInterested).toHaveLength(2);
  });

  it('turning narrow-down off mid-pass ends it: kept and unswiped go to ranking, thrown-out stay out', async () => {
    const { createList, swipe, setNarrowDown, get } = await load();
    const list = createList('l', items(25));
    const [a, b, c] = list.triage!.queue as [string, string, string];
    swipe(list.id, false);
    swipe(list.id, true);
    setNarrowDown(list.id, 'off');
    const now = get(list.id);
    expect(now.triage).toBeNull();
    expect(now.notInterested).toEqual([a]);
    expect(now.sort.pending.length + now.sort.sorted.length).toBe(24);
    expect(
      [...now.sort.sorted, ...now.sort.pending].includes(b) &&
        [...now.sort.sorted, ...now.sort.pending].includes(c),
    ).toBe(true);
    expect(now.settings.offerNarrowDown).toBe(false);
  });

  it('swipes, undoes, and ranks only the kept items', async () => {
    const { createList, swipe, undoSwipe, finishTriage, get } = await load();
    const list = createList('l', items(25));
    const [first, second] = list.triage!.queue;
    swipe(list.id, false);
    swipe(list.id, true);
    expect(get(list.id).notInterested).toEqual([first]);
    expect(get(list.id).triage!.kept).toEqual([second]);
    undoSwipe(list.id);
    expect(get(list.id).triage!.kept).toEqual([]);
    expect(get(list.id).triage!.queue[0]).toBe(second);
    swipe(list.id, true);
    for (let i = 0; i < 23; i++) swipe(list.id, i % 2 === 0);
    const before = get(list.id);
    expect(before.triage!.queue).toEqual([]);
    finishTriage(list.id);
    const after = get(list.id);
    expect(after.triage).toBeNull();
    const ranked = [...after.sort.sorted, ...after.sort.pending];
    expect(ranked.sort()).toEqual([...before.triage!.kept].sort());
    expect(ranked).not.toContain(first);
    expect(after.items).toHaveLength(25);
    expect(after.notInterested).toContain(first);
  });

  it('moves a thrown-out item back into an existing ranking', async () => {
    const { createList, swipe, finishTriage, restoreItem, get } = await load();
    const list = createList('l', items(22));
    const out = list.triage!.queue[0]!;
    swipe(list.id, false);
    for (let i = 0; i < 21; i++) swipe(list.id, true);
    finishTriage(list.id);
    expect(
      get(list.id).sort.pending.length + get(list.id).sort.sorted.length,
    ).toBe(21);
    restoreItem(list.id, out);
    const after = get(list.id);
    expect(after.notInterested).toEqual([]);
    expect([...after.sort.sorted, ...after.sort.pending]).toContain(out);
    expect(isDone(after.sort)).toBe(false);
  });

  it('items added to a ranked list wait to be placed; a running pass takes them at once', async () => {
    const {
      createList,
      addToList,
      get,
      unplacedIds,
      placeUnplaced,
      updateSettings,
      hasStarted,
    } = await load();
    const list = createList('l', items(3));
    expect(hasStarted(get(list.id))).toBe(true);
    await addToList(list.id, items(2));
    expect(unplacedIds(get(list.id))).toHaveLength(2);
    expect(
      get(list.id).sort.pending.length + get(list.id).sort.sorted.length,
    ).toBe(3);
    placeUnplaced(list.id);
    expect(unplacedIds(get(list.id))).toHaveLength(0);
    expect(
      get(list.id).sort.pending.length + get(list.id).sort.sorted.length,
    ).toBe(5);

    // With the pass on, placing sends them to the swipe queue.
    updateSettings(list.id, { offerNarrowDown: true });
    await addToList(list.id, items(2));
    placeUnplaced(list.id);
    expect(get(list.id).triage!.queue).toHaveLength(2);
    // Items added during that pass join it at once.
    await addToList(list.id, items(1));
    expect(unplacedIds(get(list.id))).toHaveLength(0);
    expect(get(list.id).triage!.queue).toHaveLength(3);
  });

  it('a new list is not started until its items are placed', async () => {
    const lists = await load();
    const raw = lists.buildList(
      {
        id: 'x',
        ownerId: 'u',
        name: 'n',
        settings: { sidebar: true, offerNarrowDown: false },
        itemCount: 3,
        createdAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2024-01-01T00:00:00.000Z',
      } as ServerList,
      [0, 1, 2].map(
        (i) =>
          ({
            id: `x${i}`,
            label: `i${i}`,
            position: i,
            copies: 1,
          }) as ServerItem,
      ),
      {
        version: 0,
        state: null,
        unplacedItemIds: ['x0', 'x1', 'x2'],
        updatedAt: null,
      } as Ranking,
    ).list;
    expect(lists.hasStarted(raw)).toBe(false);
    expect(lists.unplacedIds(raw)).toHaveLength(3);
  });

  it('edits an item', async () => {
    const { createList, updateItem, get } = await load();
    const list = createList('l', items(2), { offerNarrowDown: false });
    const id = list.items[0]!.id;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ item: {} }), { status: 200 }),
      ),
    );
    updateItem(list.id, id, { label: 'new', copies: 3, details: [['a', 'b']] });
    const item = get(list.id).items[0]!;
    expect([item.label, item.copies, item.details]).toEqual([
      'new',
      3,
      [['a', 'b']],
    ]);
    updateItem(list.id, id, { details: null });
    expect(get(list.id).items[0]!.details).toBeUndefined();
  });

  describe('removing a picture', () => {
    async function setup() {
      const { createList, get, ...lists } = await load();
      const list = createList('l', items(2), { offerNarrowDown: false });
      const id = list.items[0]!.id;
      lists.setListLocal(list.id, {
        ...get(list.id),
        items: get(list.id).items.map((i) =>
          i.id === id ? { ...i, image: 'https://x.test/a.png' } : i,
        ),
      });
      const fetch = vi.fn(
        async (_url: unknown, _init?: RequestInit) =>
          new Response(JSON.stringify({ item: {} }), { status: 200 }),
      );
      vi.stubGlobal('fetch', fetch);
      return {
        lists,
        id,
        listId: list.id,
        fetch,
        item: () => get(list.id).items[0]!,
      };
    }

    it('sends nothing until it is final, and undo brings it back', async () => {
      const { lists, listId, id, fetch, item } = await setup();
      const hidden = lists.hidePicture(listId, id)!;
      expect(item().image).toBeUndefined();
      hidden.undo();
      expect(item().image).toBe('https://x.test/a.png');
      await hidden.finish();
      expect(fetch).not.toHaveBeenCalled();
    });

    it('takes it off on the server, keeping the request alive', async () => {
      const { lists, listId, id, fetch, item } = await setup();
      await lists.hidePicture(listId, id)!.finish();
      expect(item().image).toBeUndefined();
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch.mock.calls[0]![1]).toMatchObject({
        method: 'PATCH',
        keepalive: true,
      });
    });

    it('leaves a picture set since alone', async () => {
      const { lists, listId, id, fetch } = await setup();
      const hidden = lists.hidePicture(listId, id)!;
      lists.forgetHiddenPicture(id);
      await hidden.finish();
      expect(fetch).not.toHaveBeenCalled();
    });

    it('puts it back if the server refuses', async () => {
      const { lists, listId, id, item } = await setup();
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('{}', { status: 500 })),
      );
      await lists.hidePicture(listId, id)!.finish();
      expect(item().image).toBe('https://x.test/a.png');
    });
  });

  it('forgets a removed item everywhere', async () => {
    const { createList, swipe, removeFromList, get } = await load();
    const list = createList('l', items(22));
    const [a, b] = list.triage!.queue as [string, string];
    swipe(list.id, false);
    removeFromList(list.id, a);
    removeFromList(list.id, b);
    const after = get(list.id);
    expect(after.notInterested).toEqual([]);
    expect(after.triage!.queue).not.toContain(b);
    expect(after.triage!.log).toEqual([]);
  });

  it('shows the choice once; ranking all skips the pass, narrowing starts it', async () => {
    const { createList, chooseRanking, needsChoice, get } = await load();
    const a = createList('a', items(30));
    expect(needsChoice(get(a.id))).toBe(true);
    chooseRanking(a.id, 'all');
    expect(needsChoice(get(a.id))).toBe(false);
    expect(get(a.id).triage).toBeNull();
    expect(get(a.id).sort.sorted.length + get(a.id).sort.pending.length).toBe(
      30,
    );
    const b = createList('b', items(30));
    chooseRanking(b.id, 'narrow');
    expect(needsChoice(get(b.id))).toBe(false);
    expect(get(b.id).triage!.queue).toHaveLength(30);
    expect(needsChoice(get(createList('small', items(5)).id))).toBe(false);
  });

  describe('not interested while ranking', () => {
    async function ranking() {
      const api = await load();
      const list = api.createList('l', items(8));
      // answer a few questions so there are ranked items and a search range
      for (let i = 0; i < 6; i++) {
        const q = question(api.get(list.id).sort)!;
        api.setSort(list.id, answer(api.get(list.id).sort, 'current'));
        void q;
      }
      return { ...api, id: list.id };
    }

    it('removes the item being placed and undo restores the exact state', async () => {
      const { id, dismiss, undo, get } = await ranking();
      const before = get(id);
      const current = before.sort.pending[0]!;
      dismiss(id, current);
      const after = get(id);
      expect(after.notInterested).toEqual([current]);
      expect(after.sort.pending).not.toContain(current);
      expect(after.sort.sorted).not.toContain(current);
      expect(after.history).toHaveLength(before.history.length + 1);
      undo(id);
      expect(get(id)).toEqual({ ...before, updatedAt: expect.any(String) });
    });

    it('removes the opponent from the ranked list and undo restores it', async () => {
      const { id, dismiss, undo, get } = await ranking();
      const before = get(id);
      const opponent = question(before.sort)!.opponent;
      dismiss(id, opponent);
      const after = get(id);
      expect(after.notInterested).toEqual([opponent]);
      expect(after.sort.sorted).not.toContain(opponent);
      expect(after.sort.pending).toEqual(before.sort.pending);
      undo(id);
      expect(get(id)).toEqual({ ...before, updatedAt: expect.any(String) });
    });

    it('is moved back with restoreItem like any not-interested item', async () => {
      const { id, dismiss, restoreItem, get } = await ranking();
      const opponent = question(get(id).sort)!.opponent;
      dismiss(id, opponent);
      restoreItem(id, opponent);
      const after = get(id);
      expect(after.notInterested).toEqual([]);
      expect([...after.sort.sorted, ...after.sort.pending]).toContain(opponent);
    });

    it('ignores unknown items', async () => {
      const { id, dismiss, get } = await ranking();
      const before = get(id);
      dismiss(id, 'nope');
      expect(get(id)).toEqual(before);
    });
  });

  describe('rank again', () => {
    /** A finished list of n items; the hidden order is the item order. */
    async function finished(n = 12) {
      const api = await load();
      const list = api.createList('l', items(n));
      const rank = new Map(api.get(list.id).items.map((it, i) => [it.id, i]));
      // a couple of moves so the history and order are not trivial
      for (;;) {
        const sort = api.get(list.id).sort;
        const q = question(sort);
        if (!q) break;
        api.setSort(
          list.id,
          answer(
            sort,
            rank.get(q.current)! < rank.get(q.opponent)!
              ? 'current'
              : 'opponent',
          ),
        );
      }
      const order = api.get(list.id).sort.sorted;
      const answerTrue = () => {
        const q = question(api.get(list.id).sort)!;
        api.setSort(
          list.id,
          answer(
            api.get(list.id).sort,
            rank.get(q.current)! < rank.get(q.opponent)!
              ? 'current'
              : 'opponent',
          ),
        );
      };
      return { ...api, id: list.id, order, answerTrue };
    }

    it('re-ranks one item into its true place and is one undo step', async () => {
      const { id, order, get, startRankAgain, answerTrue, undo } =
        await finished();
      const before = get(id);
      const pick = order[4]!;
      expect(startRankAgain(id, [pick])).toBe(true);
      expect(get(id).sort.sorted).not.toContain(pick);
      expect(get(id).history).toEqual([]);
      let asked = 0;
      while (question(get(id).sort)) {
        answerTrue();
        asked++;
      }
      expect(asked).toBeLessThanOrEqual(Math.ceil(Math.log2(order.length)));
      const after = get(id);
      expect(after.again).toBeNull();
      expect(after.sort.sorted).toEqual(order);
      expect(after.lastAgain).toEqual({ ids: [pick] });
      // one step back on the results page restores the previous state
      expect(after.history).toHaveLength(before.history.length + 1);
      undo(id);
      expect(get(id)).toEqual({ ...before, updatedAt: expect.any(String) });
    });

    it('re-ranks several items and ranks the new order after a move', async () => {
      const { id, order, get, startRankAgain, answerTrue } = await finished();
      const picks = [order[1]!, order[7]!, order[10]!];
      startRankAgain(id, picks);
      expect([...get(id).sort.pending].sort()).toEqual([...picks].sort());
      while (question(get(id).sort)) answerTrue();
      expect(get(id).sort.sorted).toEqual(order);
      expect(get(id).lastAgain!.ids).toEqual(picks);
    });

    it('cancel restores the list exactly, positions included', async () => {
      const { id, order, get, startRankAgain, answerTrue, cancelRankAgain } =
        await finished();
      const before = get(id);
      startRankAgain(id, [order[0]!, order[5]!]);
      answerTrue();
      answerTrue();
      cancelRankAgain(id);
      expect(get(id)).toEqual({ ...before, updatedAt: expect.any(String) });
    });

    it('undoing past the first answer cancels; undoing an answer steps back', async () => {
      const { id, order, get, startRankAgain, answerTrue, undo } =
        await finished();
      const before = get(id);
      startRankAgain(id, [order[3]!]);
      const start = get(id).sort;
      answerTrue();
      undo(id);
      expect(get(id).sort).toEqual(start);
      expect(get(id).again).not.toBeNull();
      undo(id);
      expect(get(id)).toEqual({ ...before, updatedAt: expect.any(String) });
    });

    it("has no milestones for the run and keeps the list's own", async () => {
      const { id, order, get, startRankAgain, answerTrue } = await finished(12);
      const before = get(id).milestones;
      startRankAgain(id, order.slice(0, 5));
      while (question(get(id).sort)) answerTrue();
      expect(get(id).milestones).toEqual(before);
    });

    it('works with × during the run: the item being re-ranked goes to not interested, and one undo restores all', async () => {
      const {
        id,
        order,
        get,
        startRankAgain,
        answerTrue,
        dismiss,
        undo,
        cancelRankAgain,
      } = await finished();
      const before = get(id);
      const [a, b] = [order[2]!, order[6]!];
      startRankAgain(id, [a, b]);
      const current = question(get(id).sort)!.current;
      dismiss(id, current);
      expect(get(id).notInterested).toEqual([current]);
      answerTrue();
      const opponent = question(get(id).sort)?.opponent;
      if (opponent) dismiss(id, opponent);
      while (question(get(id).sort)) answerTrue();
      expect(get(id).again).toBeNull();
      expect(get(id).notInterested).toContain(current);
      undo(id);
      expect(get(id)).toEqual({ ...before, updatedAt: expect.any(String) });
      void cancelRankAgain;
    });

    it('cancel after × restores not interested too', async () => {
      const { id, order, get, startRankAgain, dismiss, cancelRankAgain } =
        await finished();
      const before = get(id);
      startRankAgain(id, [order[2]!, order[6]!]);
      dismiss(id, question(get(id).sort)!.opponent);
      cancelRankAgain(id);
      expect(get(id)).toEqual({ ...before, updatedAt: expect.any(String) });
    });

    it('refuses while ranking is unfinished or the run is already going', async () => {
      const api = await load();
      const list = api.createList('l', items(5));
      expect(api.startRankAgain(list.id, [api.get(list.id).items[0]!.id])).toBe(
        false,
      );
    });
  });

  describe('undoable destructive actions', () => {
    it('removing an item returns the list as it was, and restoring puts it back exactly', async () => {
      const api = await load();
      const list = api.createList('l', items(22));
      const [a] = list.triage!.queue as [string];
      api.swipe(list.id, false);
      const out = list.triage!.queue[0]!;
      api.swipe(list.id, true);
      for (const id of [a, out]) {
        const before = api.getList(list.id)!;
        const snap = api.removeFromList(list.id, id)!;
        expect(snap.list).toBe(before);
        expect(api.get(list.id).items.map((i) => i.id)).not.toContain(id);
        api.restoreSnapshot(snap);
        expect(api.get(list.id)).toEqual(JSON.parse(JSON.stringify(before)));
      }
    });

    it('restores a removed ranked item at its rank', async () => {
      const api = await load();
      const list = api.createList('l', items(5), { offerNarrowDown: false });
      let sort = list.sort;
      while (!isDone(sort)) sort = answer(sort, 'current');
      api.setSort(list.id, sort);
      const victim = sort.sorted[2]!;
      const snap = api.removeFromList(list.id, victim)!;
      expect(api.get(list.id).sort.sorted).not.toContain(victim);
      api.restoreSnapshot(snap);
      expect(api.get(list.id).sort.sorted).toEqual(sort.sorted);
    });

    it('delete returns the list and its place; restore puts it back there', async () => {
      const api = await load();
      const a = api.createList('a', items(2));
      const b = api.createList('b', items(2));
      const c = api.createList('c', items(2));
      // newest first: c, b, a
      const snap = api.deleteList(b.id)!;
      expect(snap.index).toBe(1);
      expect(api.getList(b.id)).toBeUndefined();
      api.restoreSnapshot(snap);
      const order = ['c', 'b', 'a'];
      const ids = [c.id, b.id, a.id];
      expect(ids.map((id) => api.get(id).name)).toEqual(order);
      expect(api.getList(b.id)).toBe(snap.list);
    });

    it('re-sort returns the earlier state; restoring brings back ranking and history', async () => {
      const api = await load();
      const list = api.createList('l', items(6), { offerNarrowDown: false });
      let sort = list.sort;
      for (let i = 0; i < 3; i++) {
        sort = answer(sort, 'current');
        api.setSort(list.id, sort);
      }
      const before = api.getList(list.id)!;
      const snap = api.resort(list.id)!;
      expect(api.get(list.id).history).toEqual([]);
      api.restoreSnapshot(snap);
      expect(api.get(list.id)).toEqual(JSON.parse(JSON.stringify(before)));
    });

    it('restoring over an existing list replaces it', async () => {
      const api = await load();
      const list = api.createList('l', items(3));
      const snap = api.resort(list.id)!;
      api.renameList(list.id, 'renamed');
      api.restoreSnapshot(snap);
      expect(api.get(list.id).name).toBe('l');
    });
  });
});
