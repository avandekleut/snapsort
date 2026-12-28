import { describe, expect, it } from 'vitest';
import { isHttpsLink } from './item-link';

describe('isHttpsLink', () => {
  it('takes https links only', () => {
    expect(isHttpsLink('https://example.com/a.png')).toBe(true);
    expect(isHttpsLink('  https://example.com/a.png ')).toBe(true);
    expect(isHttpsLink('http://example.com/a.png')).toBe(false);
    expect(isHttpsLink('javascript:alert(1)')).toBe(false);
    expect(isHttpsLink('data:image/png;base64,AAAA')).toBe(false);
    expect(isHttpsLink('example.com/a.png')).toBe(false);
    expect(isHttpsLink('')).toBe(false);
  });
});
