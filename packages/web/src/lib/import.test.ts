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
  it('reads quantity as copies and keeps the other headed columns as details', () => {
    expect(
      parseRows([
        ['Name', 'Quantity', 'Set number', 'Image', 'Category'],
        ['Castle', 3, 7094, 'https://x.test/c.png', 'Knights'],
        ['Pirate ship', '', '', '', ''],
        ['Dragon', 'lots', 10, '', 'Fantasy'],
        ['Plain', 0, '', '', ''],
      ]),
    ).toEqual([
      {
        label: 'Castle',
        image: 'https://x.test/c.png',
        copies: 3,
        details: { 'Set number': '7094', Category: 'Knights' },
      },
      { label: 'Pirate ship' },
      { label: 'Dragon', details: { 'Set number': '10', Category: 'Fantasy' } },
      { label: 'Plain' },
    ]);
  });

  it('uses header names to find columns', () => {
    expect(
      parseRows([
        ['Image URL', 'Notes', 'Name'],
        ['https://x.test/a.png', 'n', 'A'],
        ['', '', 'B'],
      ]),
    ).toEqual([
      {
        label: 'A',
        image: 'https://x.test/a.png',
        details: { Notes: 'n' },
      },
      { label: 'B' },
    ]);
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

  it('reads a Lego-draft inventory: "Set Name" is the name, quantity is copies', () => {
    const items = parseRows([
      [
        'Set Number',
        'Quantity',
        'Total Quantity',
        'Lots',
        'Quantity Per Lot',
        'Category',
        'Set Name',
      ],
      [10280, 1, 1, 1, 1, 'Icons', 'Flower Bouquet'],
      [11031, 5, 5, 5, 1, 'Classic', 'Creative Space'],
    ]);
    expect(items).toEqual([
      {
        label: 'Flower Bouquet',
        copies: 1,
        details: { 'Set Number': '10280', Lots: '1', Category: 'Icons' },
      },
      {
        label: 'Creative Space',
        copies: 5,
        details: { 'Set Number': '11031', Lots: '5', Category: 'Classic' },
      },
    ]);
  });
});
