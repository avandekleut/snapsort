import { describe, expect, it } from 'vitest';
import {
  fieldsToDetails,
  pastedFields,
  suggestKeys,
  usedKeys,
} from './detail-fields';

describe('fieldsToDetails', () => {
  it('keeps the typed order, trims and drops half-filled rows', () => {
    expect(
      fieldsToDetails([
        { key: ' Players ', value: ' 4 ' },
        { key: 'Time', value: '30' },
        { key: 'Age', value: '' },
        { key: '', value: 'x' },
      ]),
    ).toEqual([
      ['Players', '4'],
      ['Time', '30'],
    ]);
  });

  it('keeps one row per name, the last value winning', () => {
    expect(
      fieldsToDetails([
        { key: 'A', value: '1' },
        { key: 'B', value: '2' },
        { key: 'A', value: '3' },
      ]),
    ).toEqual([
      ['A', '3'],
      ['B', '2'],
    ]);
  });

  it('is null with nothing to keep', () => {
    expect(fieldsToDetails([{ key: '', value: '' }])).toBeNull();
  });
});

describe('pastedFields', () => {
  it('splits lines at the first colon or tab', () => {
    expect(
      pastedFields('Players: 4\r\nTime\t30\n\nLink: https://x.test/a\nAge'),
    ).toEqual([
      { key: 'Players', value: '4' },
      { key: 'Time', value: '30' },
      { key: 'Link', value: 'https://x.test/a' },
      { key: 'Age', value: '' },
    ]);
    expect(pastedFields('Set number: 10280')).toEqual([
      { key: 'Set number', value: '10280' },
    ]);
  });

  it('leaves a plain name to be pasted as usual', () => {
    expect(pastedFields('Players')).toBeNull();
    expect(pastedFields('Players\n')).toBeNull();
  });
});

describe('key suggestions', () => {
  const items = [
    { id: 'a', details: [['Mine', '1']] as [string, string][] },
    {
      id: 'b',
      details: [
        ['Players', '2'],
        ['Time', '3'],
      ] as [string, string][],
    },
    { id: 'c', details: [['Players', '5']] as [string, string][] },
  ];
  const known = usedKeys(items, 'a');

  it('lists what other items use, once each', () => {
    expect(known).toEqual(['Players', 'Time']);
  });

  it('matches what is typed, without names already in a row', () => {
    const rows = [
      { key: 'Time', value: '' },
      { key: 'pla', value: '' },
    ];
    expect(suggestKeys(known, rows, 1)).toEqual(['Players']);
    expect(suggestKeys(known, [{ key: '', value: '' }], 0)).toEqual(known);
    expect(suggestKeys(known, [{ key: 'Time', value: '' }], 0)).toEqual([]);
  });
});
