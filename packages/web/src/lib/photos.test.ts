import { describe, expect, it } from 'vitest';
import { photoLabels } from './photos';

describe('photoLabels', () => {
  it('keeps typed names, trimmed, in order', () => {
    expect(photoLabels([' Catan ', 'Azul'])).toEqual(['Catan', 'Azul']);
  });
  it('names the rest after their position', () => {
    expect(photoLabels(['', 'Azul', '  ', ''])).toEqual([
      'Photo 1',
      'Azul',
      'Photo 3',
      'Photo 4',
    ]);
  });
});
