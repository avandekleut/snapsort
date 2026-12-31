import { describe, expect, it } from 'vitest';
import {
  buildItems,
  decodeText,
  guessRoles,
  importNotes,
  isSpreadsheetFile,
  needsColumns,
  parseLines,
  parseRows,
  readSheet,
  setRole,
} from './import';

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

describe('importNotes', () => {
  const header = ['Name', 'Quantity'];
  const roles = ['name', 'copies'] as const;
  const notes = (body: string[][]) => importNotes(header, body, [...roles]);

  it('says nothing when every row is taken as written', () => {
    expect(
      notes([
        ['A', '2'],
        ['B', ''],
      ]),
    ).toEqual([]);
  });

  it('counts rows with no name and copies it can’t take', () => {
    expect(
      notes([
        ['', '2'],
        ['B', 'x'],
        ['C', '0'],
        ['D', '100000'],
      ]),
    ).toEqual([
      '1 row skipped: no name',
      '1 row’s copies wasn’t a number, so it’s 1',
      '1 row’s copies was under 1, so it’s 1',
      expect.stringMatching(/^1 row’s copies was over \d+, so it’s \d+$/),
    ]);
  });

  it('says decimal copies are rounded down', () => {
    expect(notes([['A', '2.5']])).toEqual([
      '1 row’s copies wasn’t whole, so it’s rounded down',
    ]);
    expect(
      notes([
        ['A', '2.5'],
        ['B', '1.9'],
        ['C', '3.0'],
      ]),
    ).toEqual(['2 rows’ copies weren’t whole, so they’re rounded down']);
    expect(
      buildItems(header, [['A', '2.5']], [...roles]).map((i) => i.copies),
    ).toEqual([2]);
  });

  it('counts in the plural', () => {
    expect(
      notes([
        ['', '1'],
        ['', '1'],
        ['B', 'x'],
        ['C', 'y'],
      ]),
    ).toEqual([
      '2 rows skipped: no name',
      '2 rows’ copies weren’t numbers, so they’re 1',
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
        details: [
          ['Set number', '7094'],
          ['Category', 'Knights'],
        ],
      },
      { label: 'Pirate ship' },
      {
        label: 'Dragon',
        details: [
          ['Set number', '10'],
          ['Category', 'Fantasy'],
        ],
      },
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
        details: [['Notes', 'n']],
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

  it('reads a Lego-draft inventory: "Set Name" is the name, quantity is copies, Lots repeats it', () => {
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
        details: [
          ['Set Number', '10280'],
          ['Category', 'Icons'],
        ],
      },
      {
        label: 'Creative Space',
        copies: 5,
        details: [
          ['Set Number', '11031'],
          ['Category', 'Classic'],
        ],
      },
    ]);
  });
});

const LEGO_HEADER = [
  'Set Number',
  'Quantity',
  'Total Quantity',
  'Lots',
  'Quantity Per Lot',
  'Picked',
  'Category',
  'Set Name',
];
const LEGO_BODY = [
  ['10280', '1', '1', '1', '1', '', 'Icons', 'Flower Bouquet'],
  ['11031', '5', '5', '5', '1', '', 'Classic', 'Creative Space'],
  ['21325', '2', '2', '2', '1', '', 'Ideas', 'Medieval Blacksmith'],
];

describe('guessRoles', () => {
  it('reads the 2023 Lego header', () => {
    expect(guessRoles(LEGO_HEADER, LEGO_BODY)).toEqual([
      'detail', // Set Number
      'copies', // Quantity
      'skip', // Total Quantity
      'skip', // Lots: repeats Quantity row for row
      'skip', // Quantity Per Lot
      'skip', // Picked: empty
      'detail', // Category
      'name', // Set Name
    ]);
  });

  it('skips columns that are empty or the same in every row', () => {
    expect(
      guessRoles(
        ['Name', 'Colour', 'Notes', 'Kind'],
        [
          ['A', 'red', '', 'x'],
          ['B', 'red', '', 'y'],
        ],
      ),
    ).toEqual(['name', 'skip', 'skip', 'detail']);
  });

  it('keeps a single-valued column when it is the only Name candidate', () => {
    expect(
      guessRoles(
        ['Quantity', 'Thing'],
        [
          ['2', 'same'],
          ['3', 'same'],
        ],
      ),
    ).toEqual(['copies', 'name']);
  });

  it('gives Name, Copies and Picture to one column each', () => {
    const roles = guessRoles(
      ['Name', 'Title', 'Qty', 'Count', 'Image', 'Photo'],
      [
        ['A', 'a', '1', '2', 'https://x.test/1.png', 'https://x.test/2.png'],
        ['B', 'b', '3', '4', 'https://x.test/3.png', 'https://x.test/4.png'],
      ],
    );
    for (const role of ['name', 'copies', 'picture'] as const)
      expect(roles.filter((r) => r === role)).toHaveLength(1);
  });
});

describe('setRole and buildItems', () => {
  const header = ['Name', 'Qty', 'Kind'];
  const body = [
    ['A', '2', 'x'],
    ['B', '3', 'y'],
  ];

  it('changing a role changes the items', () => {
    const roles = guessRoles(header, body);
    expect(buildItems(header, body, roles)[0]).toEqual({
      label: 'A',
      copies: 2,
      details: [['Kind', 'x']],
    });
    expect(buildItems(header, body, setRole(roles, 2, 'skip'))[0]).toEqual({
      label: 'A',
      copies: 2,
    });
    expect(buildItems(header, body, setRole(roles, 1, 'detail'))[0]).toEqual({
      label: 'A',
      details: [
        ['Qty', '2'],
        ['Kind', 'x'],
      ],
    });
  });

  it('moves the previous holder of Name, Copies or Picture to Detail', () => {
    const roles = guessRoles(header, body);
    expect(setRole(roles, 2, 'name')).toEqual(['detail', 'copies', 'name']);
    expect(setRole(roles, 2, 'copies')).toEqual(['name', 'detail', 'copies']);
    expect(setRole(roles, 1, 'picture')).toEqual(['name', 'picture', 'detail']);
  });

  it('makes no items without a Name column', () => {
    expect(
      buildItems(header, body, setRole(guessRoles(header, body), 0, 'skip')),
    ).toEqual([]);
  });

  it('labels a blank heading as its column', () => {
    expect(buildItems(['Name', ''], [['A', 'x']], ['name', 'detail'])).toEqual([
      { label: 'A', details: [['Column 2', 'x']] },
    ]);
  });
});

describe('readSheet', () => {
  it('is a table when there is a header row', () => {
    const sheet = readSheet([LEGO_HEADER, ...LEGO_BODY]);
    expect(sheet.kind).toBe('table');
    if (sheet.kind === 'table') expect(sheet.table.body).toHaveLength(3);
  });

  it('is plain names for a single column without a header', () => {
    expect(readSheet([['A'], ['B']])).toEqual({
      kind: 'plain',
      items: [{ label: 'A' }, { label: 'B' }],
    });
    // Also when the one column isn't the first.
    expect(
      readSheet([
        ['', 'A'],
        ['', 'B'],
      ]),
    ).toEqual({ kind: 'plain', items: [{ label: 'A' }, { label: 'B' }] });
  });

  it('is a table with untitled columns without a header', () => {
    const sheet = readSheet([
      ['A', 'red'],
      ['B', 'blue'],
    ]);
    expect(sheet.kind === 'table' && sheet.table.header).toEqual(['', '']);
  });
});

describe('needsColumns', () => {
  const needs = (rows: string[][]) => {
    const sheet = readSheet(rows);
    return sheet.kind === 'table' && needsColumns(sheet.table);
  };

  it('is false when there are only names', () => {
    expect(needs([['Name'], ['A'], ['B']])).toBe(false);
    expect(needs([['A'], ['B']])).toBe(false);
    // Empty columns, and ones that say the same in every row, add nothing.
    expect(
      needs([
        ['Name', 'Notes', 'Kind'],
        ['A', '', 'toy'],
        ['B', '', 'toy'],
      ]),
    ).toBe(false);
  });

  it('is true when another column has something to take', () => {
    expect(
      needs([
        ['Name', 'Quantity'],
        ['A', '1'],
        ['B', '1'],
      ]),
    ).toBe(true);
    expect(
      needs([
        ['Name', 'Kind'],
        ['A', 'x'],
      ]),
    ).toBe(true);
    expect(
      needs([
        ['Name', ''],
        ['A', 'x'],
        ['B', 'y'],
      ]),
    ).toBe(true);
    expect(
      needs([
        ['A', 'https://x.test/a.png'],
        ['B', 'https://x.test/b.png'],
      ]),
    ).toBe(true);
  });

  it('is true when no column was taken for the name', () => {
    expect(needs([['Image'], ['https://x.test/a.png']])).toBe(true);
  });

  it('is false for a header with no rows', () => {
    expect(needs([['Name', 'Quantity']])).toBe(false);
  });
});

describe('decodeText', () => {
  const utf8 = (s: string) => new TextEncoder().encode(s);

  it('reads UTF-8, and Windows-1252 when it is not UTF-8', () => {
    expect(decodeText(utf8('\uFEFFCafé 日本'))).toBe('Café 日本');
    expect(decodeText(new Uint8Array([0x43, 0x61, 0x66, 0xe9]))).toBe('Café');
  });

  it('refuses binary files', () => {
    expect(() => decodeText(new Uint8Array([1, 2, 0, 3]))).toThrow('text file');
    expect(() => decodeText(utf8('%PDF-1.7'))).toThrow('text file');
  });
});

describe('isSpreadsheetFile', () => {
  it('goes by the extension', () => {
    expect(isSpreadsheetFile({ name: 'a.XLSX' })).toBe(true);
    expect(isSpreadsheetFile({ name: 'a.pdf' })).toBe(false);
  });
});
