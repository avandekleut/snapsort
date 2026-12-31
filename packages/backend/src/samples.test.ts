import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { schulze, tieAt, type Ballot } from 'shared';
import { describe, expect, it } from 'vitest';
import { SAMPLE_LISTS, samplePicture } from './samples';

const permutations = (xs: readonly string[]): string[][] =>
  xs.length < 2
    ? [[...xs]]
    : xs.flatMap((x, i) =>
        permutations(xs.toSpliced(i, 1)).map((rest) => [x, ...rest]),
      );

const ballot = (ranked: readonly string[]): Ballot => ({
  ranked: [...ranked],
  waiting: [],
  out: [],
  placing: null,
});

describe('sample lists', () => {
  it('have a picture file for every item', () => {
    for (const [, picture] of SAMPLE_LISTS.flatMap((s) => s.items)) {
      const file = new URL(
        `../../web/public${samplePicture(picture)}`,
        import.meta.url,
      );
      expect(existsSync(fileURLToPath(file)), picture).toBe(true);
    }
  });

  it('rank every item', () => {
    for (const sample of SAMPLE_LISTS)
      for (const person of sample.people)
        expect([...person.ranked].sort()).toEqual(
          sample.items.map(([, picture]) => picture).sort(),
        );
  });

  it('give Team lunch one winner whatever the visitor ranks', () => {
    const lunch = SAMPLE_LISTS.find((s) => s.key === 'lunch')!;
    const ids = lunch.items.map(([, picture]) => picture);
    const theirs = lunch.people.map((p) => ballot(p.ranked));
    for (const mine of permutations(ids)) {
      const { order } = schulze(ids, [...theirs, ballot(mine)]);
      expect(tieAt(order, 1)).toBeNull();
      // Whichever of the three the visitor likes best.
      expect(order[0]!.id).toBe(
        mine.find((id) => ['tacos', 'ramen', 'pizza'].includes(id)),
      );
    }
  });
});
