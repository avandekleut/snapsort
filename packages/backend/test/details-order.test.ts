import { describe, expect, it } from 'vitest';
import { Browser } from './helpers';

// Names a map would not keep in order: DynamoDB shuffles them, and a
// JavaScript object puts a number-like one ("2024") first.
const typed: [string, string][] = [
  ['Players', '4'],
  ['Time', '30 min'],
  ['Age', '8+'],
  ['2024', 'yes'],
  ['BGG', '7.4'],
];

describe('details order', () => {
  it('keeps the order details were typed in, through adding and editing', async () => {
    const alice = new Browser();
    const made = await alice.json('/api/lists', {
      json: { name: 'Games', items: [{ label: 'Azul', details: typed }] },
    });
    const path = `/api/lists/${made.body.list.id}`;
    const read = await alice.json(path);
    expect(read.body.items[0].details).toEqual(typed);

    const id = read.body.items[0].id;
    const reversed = [...typed].reverse();
    const patched = await alice.json(`${path}/items/${id}`, {
      method: 'PATCH',
      json: { details: reversed },
    });
    expect(patched.body.item.details).toEqual(reversed);
    expect((await alice.json(path)).body.items[0].details).toEqual(reversed);
  });

  it('keeps one pair per name, the last value winning', async () => {
    const alice = new Browser();
    const made = await alice.json('/api/lists', {
      json: {
        name: 'Games',
        items: [
          {
            label: 'Azul',
            details: [
              ['Time', '20'],
              ['Age', '8'],
              ['Time', '30'],
            ],
          },
        ],
      },
    });
    expect(made.body.items[0].details).toEqual([
      ['Time', '30'],
      ['Age', '8'],
    ]);
  });

  it('refuses details sent as a map', async () => {
    const res = await new Browser().json('/api/lists', {
      json: {
        name: 'Games',
        items: [{ label: 'Azul', details: { Players: '2' } }],
      },
    });
    expect(res.status).toBe(400);
  });
});
