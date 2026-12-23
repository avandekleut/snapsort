import { describe, expect, it } from 'vitest';
import { nameFromFile } from './images';

describe('nameFromFile', () => {
  it('drops the extension', () => {
    expect(nameFromFile({ name: 'IMG_2041 copy.jpeg' })).toBe('IMG_2041 copy');
  });
  it('drops only the last extension', () => {
    expect(nameFromFile({ name: 'a.b.png' })).toBe('a.b');
  });
  it('keeps names without an extension', () => {
    expect(nameFromFile({ name: 'photo' })).toBe('photo');
  });
  it('keeps dotfile-like names rather than returning nothing', () => {
    expect(nameFromFile({ name: '.png' })).toBe('.png');
  });
});
