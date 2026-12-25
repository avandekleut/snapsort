import { afterEach, describe, expect, it, vi } from 'vitest';
import { newId } from './id';

describe('newId', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is a UUID v4 string', () => {
    expect(newId()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('is unique over many calls', () => {
    const ids = new Set(Array.from({ length: 10000 }, newId));
    expect(ids.size).toBe(10000);
  });

  it('works without crypto.randomUUID (insecure contexts)', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: crypto.getRandomValues.bind(crypto),
    });
    expect(crypto.randomUUID).toBeUndefined();
    expect(newId()).toMatch(/^[0-9a-f-]{36}$/);
  });
});
