import { describe, expect, it } from 'vitest';
import { showKeepBanner } from './keep-banner';

describe('showKeepBanner', () => {
  const base = { hasEmail: false, ownCount: 3, dismissed: false };
  it('shows for a guest with 3 or more lists', () => {
    expect(showKeepBanner(base)).toBe(true);
    expect(showKeepBanner({ ...base, ownCount: 10 })).toBe(true);
  });
  it('hides under 3 lists', () => {
    expect(showKeepBanner({ ...base, ownCount: 2 })).toBe(false);
  });
  it('hides when signed in', () => {
    expect(showKeepBanner({ ...base, hasEmail: true })).toBe(false);
  });
  it('hides once dismissed', () => {
    expect(showKeepBanner({ ...base, dismissed: true })).toBe(false);
  });
});
