import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queueAdd } from './add-queue';
import { addToList, type Item } from './lists';

vi.mock('./lists', () => ({ addToList: vi.fn() }));
vi.mock('./people', () => ({ refreshPeople: vi.fn() }));

const add = vi.mocked(addToList);

describe('queueAdd', () => {
  beforeEach(() => {
    add.mockReset();
  });

  it('sends one add at a time, in order', async () => {
    const release: (() => void)[] = [];
    add.mockImplementation(
      () => new Promise<Item[]>((done) => release.push(() => done([]))),
    );
    const first = queueAdd('a', [{ label: 'one' }]);
    const second = queueAdd('a', [{ label: 'two' }]);
    await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    release[0]!();
    await first;
    await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(2));
    release[1]!();
    await second;
    expect(add.mock.calls.map((c) => c[1][0]!.label)).toEqual(['one', 'two']);
  });

  it('carries on after a failure', async () => {
    add.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([]);
    const first = queueAdd('b', [{ label: 'one' }]);
    const second = queueAdd('b', [{ label: 'two' }]);
    await expect(first).rejects.toThrow('offline');
    await expect(second).resolves.toEqual([]);
  });
});
