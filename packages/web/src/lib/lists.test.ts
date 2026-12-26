import { beforeEach, describe, expect, it, vi } from 'vitest';
import { answer, isDone, question } from './insertion';

/** A tiny in-memory localStorage, and a fresh copy of the module per test. */
async function load(saved?: unknown) {
  const store = new Map<string, string>();
  if (saved) store.set('snapsort.lists.v1', JSON.stringify(saved));
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  vi.stubGlobal('window', {
    addEventListener() {},
    removeEventListener() {},
  });
  vi.resetModules();
  const lists = await import('./lists');
  const get = (id: string) =>
    (
      JSON.parse(store.get('snapsort.lists.v1')!) as ReturnType<
        typeof lists.createList
      >[]
    ).find((l) => l.id === id)!;
  return { ...lists, get };
}

const items = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ label: `item ${i}` }));

beforeEach(() => vi.unstubAllGlobals());

describe('lists', () => {
  it('loads a list saved before settings and the pass existed', async () => {
    const old = {
      id: 'old',
      name: 'Old',
      items: [{ id: 'a', label: 'a' }],
      sort: { sorted: ['a'], pending: [], lo: 0, hi: 1, answered: 0 },
      history: [],
      createdAt: '',
      updatedAt: '',
    };
    const { needsWork, get, updateSettings } = await load([old]);
    // read through the exported store
    updateSettings('old', {});
    const list = get('old');
    expect(list.settings).toEqual({ sidebar: true, offerNarrowDown: false });
    expect(list.notInterested).toEqual([]);
    expect(list.triage).toBeNull();
    expect(list.choice).toBeNull();
    expect(list.milestones).toEqual([]);
    expect(needsWork(list)).toBe(false);
  });

  it('migrates the old notInterestedPass setting and counts a started pass as chosen', async () => {
    const old = {
      id: 'old',
      name: 'Old',
      items: [{ id: 'a', label: 'a' }],
      settings: { sidebar: false, notInterestedPass: true },
      notInterested: [],
      triage: { queue: ['a'], kept: [], log: [] },
      sort: { sorted: [], pending: [], lo: 0, hi: 0, answered: 0 },
      history: [],
      createdAt: '',
      updatedAt: '',
    };
    const { get, updateSettings } = await load([old]);
    updateSettings('old', {});
    const list = get('old');
    expect(list.settings).toEqual({ sidebar: false, offerNarrowDown: true });
    expect(list.choice).toBe('narrow');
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

  it('sends items added later through the pass when it is on', async () => {
    const { createList, addToList, get, updateSettings } = await load();
    const list = createList('l', items(3));
    expect(isDone(get(list.id).sort)).toBe(false);
    addToList(list.id, items(2));
    expect(get(list.id).triage).toBeNull();
    updateSettings(list.id, { offerNarrowDown: true });
    addToList(list.id, items(2));
    const after = get(list.id);
    expect(after.triage!.queue).toHaveLength(2);
    expect(after.sort.sorted.length + after.sort.pending.length).toBe(5);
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
});
