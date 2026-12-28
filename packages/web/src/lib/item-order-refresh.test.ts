import { describe, expect, it, vi } from 'vitest';
import type { Item as ServerItem, List as ServerList, Ranking } from 'shared';

/** A refetch that started before a reorder or picture link must not undo it. */
async function load() {
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem() {},
    removeItem() {},
  });
  const server = ['a', 'b', 'c'].map(
    (id, position) => ({ id, label: id, position, copies: 1 }) as ServerItem,
  );
  const row = {
    id: 'l1',
    ownerId: 'u',
    name: 'l',
    settings: {},
    itemCount: 3,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  } as ServerList;
  const ranking = {
    version: 0,
    state: null,
    unplacedItemIds: [],
    updatedAt: null,
  } as Ranking;
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const method =
        init?.method ?? (input instanceof Request ? input.method : 'GET');
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { status: 200 });
      if (method === 'GET' && url.endsWith('/ranking')) {
        await gate;
        return json({ ranking });
      }
      if (method === 'GET') return json({ list: row, items: server });
      return json({});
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
  const order = await import('./item-order');
  const link = await import('./item-link');
  lists.seedList(lists.buildList(row, server, ranking).list);
  return { lists, order, link, release };
}

describe('refetch in flight during a local change', () => {
  it('keeps a new item order', async () => {
    const { lists, order, release } = await load();
    const refreshing = lists.refreshList('l1');
    order.reorderItems('l1', ['c', 'b', 'a']);
    release();
    await refreshing;
    expect(lists.getList('l1')!.items.map((i) => i.id)).toEqual([
      'c',
      'b',
      'a',
    ]);
  });

  it('keeps a new picture link', async () => {
    const { lists, link, release } = await load();
    const refreshing = lists.refreshList('l1');
    link.setItemLink('l1', 'b', 'https://example.com/b.png');
    release();
    await refreshing;
    expect(lists.getList('l1')!.items.find((i) => i.id === 'b')!.image).toBe(
      'https://example.com/b.png',
    );
  });
});
