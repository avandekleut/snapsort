import { describe, expect, it } from 'vitest';
import { itemInputSchema, LIMITS } from 'shared';
import { toItemInput } from './item-input';

describe('toItemInput', () => {
  it('keeps ordinary items as they are', () => {
    expect(
      toItemInput({
        label: ' Castle ',
        copies: 3,
        image: 'https://x.test/a.png',
        details: { Set: '10' },
      }),
    ).toEqual({
      label: 'Castle',
      copies: 3,
      image: 'https://x.test/a.png',
      details: { Set: '10' },
    });
  });

  it('cuts long labels, drops non-http images, and fixes copies', () => {
    const out = toItemInput({
      label: 'x'.repeat(500),
      image: 'data:image/png;base64,AAAA',
      copies: 0,
    });
    expect(out.label).toHaveLength(LIMITS.itemLabel);
    expect(out.image).toBeUndefined();
    expect(out.copies).toBe(1);
    expect(toItemInput({ label: 'a', copies: 99999 }).copies).toBe(
      LIMITS.copiesPerItem,
    );
  });

  it('always makes something the server schema accepts', () => {
    const huge = Object.fromEntries(
      Array.from({ length: 200 }, (_, i) => [
        `k${i}`.repeat(40),
        'v'.repeat(900),
      ]),
    );
    const out = toItemInput({ label: 'a', details: huge });
    expect(itemInputSchema.safeParse(out).success).toBe(true);
    expect(Object.keys(out.details!).length).toBeLessThanOrEqual(
      LIMITS.detailsPerItem,
    );
  });
});
