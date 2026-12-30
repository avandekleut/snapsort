import { describe, expect, it } from 'vitest';
import { pasteKind } from './paste';

describe('pasteKind', () => {
  it('leaves a single line to the field, trailing newline or not', () => {
    expect(pasteKind('Mango', [])).toBe('native');
    expect(pasteKind('Mango\n', [])).toBe('native');
    expect(pasteKind('Mango https://x.test/m.jpg', [])).toBe('native');
    expect(pasteKind('', [])).toBe('native');
  });

  it('adds several lines at once', () => {
    expect(pasteKind('Mango\r\nKiwi\n\nFig', [])).toBe('lines');
  });

  it('takes a picture on its own, or with its address or file name', () => {
    expect(pasteKind('', ['image.png'])).toBe('images');
    expect(pasteKind('https://x.test/m.jpg', ['image.png'])).toBe('images');
    expect(pasteKind('a.png\nb.png', ['a.png', 'b.png'])).toBe('images');
  });

  it('prefers copied cells to the picture of them', () => {
    expect(pasteKind('Mango\nKiwi', ['image.png'])).toBe('lines');
    expect(pasteKind('Mango', ['image.png'])).toBe('native');
  });
});
