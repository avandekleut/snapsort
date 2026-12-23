import { describe, expect, it } from 'vitest';
import { parseLines, parseRows } from './import';

describe('parseLines', () => {
  it('reads one item per line and skips blanks', () => {
    expect(parseLines('Apples\n\n  Pears \r\nPlums')).toEqual([
      { label: 'Apples' },
      { label: 'Pears' },
      { label: 'Plums' },
    ]);
  });

  it('takes a trailing link as the image', () => {
    expect(parseLines('Fuji apple, https://x.test/fuji.jpg')).toEqual([
      { label: 'Fuji apple', image: 'https://x.test/fuji.jpg' },
    ]);
  });
});

describe('parseRows', () => {
  it('uses header names to find columns', () => {
    expect(
      parseRows([
        ['Image URL', 'Notes', 'Name'],
        ['https://x.test/a.png', 'n', 'A'],
        ['', '', 'B'],
      ]),
    ).toEqual([{ label: 'A', image: 'https://x.test/a.png' }, { label: 'B' }]);
  });

  it('without a header, finds the column of links', () => {
    expect(
      parseRows([
        ['A', 'https://x.test/a.png'],
        ['B', 'https://x.test/b.png'],
      ]),
    ).toEqual([
      { label: 'A', image: 'https://x.test/a.png' },
      { label: 'B', image: 'https://x.test/b.png' },
    ]);
  });

  it('reads a single column of names', () => {
    expect(parseRows([['A'], [null], ['B']])).toEqual([
      { label: 'A' },
      { label: 'B' },
    ]);
  });
});
