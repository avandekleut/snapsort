import { describe, expect, it } from 'vitest';
import { defaultRowSize, loadRowSize, saveRowSize } from './row-size';

const photo = { photo: {} };
const linked = { image: 'https://example.com/a.jpg' };
const words = {};

describe('default row size', () => {
  it('is large only when most items have a picture', () => {
    expect(defaultRowSize([])).toBe('compact');
    expect(defaultRowSize([words, words])).toBe('compact');
    expect(defaultRowSize([photo, words])).toBe('compact');
    expect(defaultRowSize([photo, linked, words])).toBe('large');
    expect(defaultRowSize([photo])).toBe('large');
  });
});

describe('chosen row size', () => {
  function fakeStore() {
    const data: Record<string, string> = {};
    return {
      getItem: (k: string) => data[k] ?? null,
      setItem: (k: string, v: string) => void (data[k] = v),
    };
  }

  it('is remembered for each list on its own', () => {
    const store = fakeStore();
    expect(loadRowSize('a', store)).toBeNull();
    saveRowSize('a', 'large', store);
    expect(loadRowSize('a', store)).toBe('large');
    expect(loadRowSize('b', store)).toBeNull();
  });

  it('survives a storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('no');
      },
      setItem: () => {
        throw new Error('no');
      },
    };
    expect(loadRowSize('a', broken)).toBeNull();
    expect(() => saveRowSize('a', 'large', broken)).not.toThrow();
  });
});
