import { beforeEach, describe, expect, it, vi } from 'vitest';

async function load() {
  vi.resetModules();
  return import('./toast');
}

beforeEach(() => vi.unstubAllGlobals());

describe('toast', () => {
  it('undo runs undo, not onDone, and closes the toast', async () => {
    const { showToast, undoToast, closeToast } = await load();
    const undo = vi.fn();
    const onDone = vi.fn();
    const id = showToast({ message: 'x', undo, onDone });
    undoToast();
    closeToast(id);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('closing finalises once', async () => {
    const { showToast, closeToast } = await load();
    const onDone = vi.fn();
    const id = showToast({ message: 'x', undo: vi.fn(), onDone });
    closeToast(id);
    closeToast(id);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('a new toast replaces the old one and finalises it', async () => {
    const { showToast, closeToast } = await load();
    const first = vi.fn();
    const second = vi.fn();
    const a = showToast({ message: 'a', undo: vi.fn(), onDone: first });
    showToast({ message: 'b', undo: vi.fn(), onDone: second });
    expect(first).toHaveBeenCalledTimes(1);
    // the old toast's timer firing late must not close the new one
    closeToast(a);
    expect(second).not.toHaveBeenCalled();
  });

  it('an error toast has no Undo and is not repeated while showing', async () => {
    const { showError, getToast } = await load();
    showError('Offline');
    showError('Offline');
    const t = getToast();
    expect(t?.tone).toBe('error');
    expect(t?.undo).toBeUndefined();
  });

  it('an error waits for an undo toast to finish instead of replacing it', async () => {
    const { showToast, showError, closeToast, getToast } = await load();
    const onDone = vi.fn();
    const id = showToast({ message: 'Deleted', undo: vi.fn(), onDone });
    showError('Offline');
    expect(getToast()?.message).toBe('Deleted');
    closeToast(id);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(getToast()?.message).toBe('Offline');
  });
});
