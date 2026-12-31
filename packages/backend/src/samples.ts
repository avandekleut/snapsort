/**
 * The lists behind "Try a sample": their items, and for Team lunch the three
 * made-up people whose rankings are already in. The pictures are static files
 * of the web app (`packages/web/public/samples`), credited in
 * `docs/sample-photo-credits.md`.
 */
import type { ListSettings } from 'shared';

export interface SampleDef {
  key: 'pizza' | 'lunch';
  name: string;
  settings: Partial<ListSettings>;
  /** Label and picture file name, in list order. */
  items: readonly (readonly [label: string, picture: string])[];
  people: readonly {
    id: string;
    name: string;
    /** Picture names, best first: every item of the list. */
    ranked: readonly string[];
  }[];
}

/**
 * In the order they are created, so the last is first on the home page.
 *
 * The lunch rankings are chosen so that with any ranking of the visitor's,
 * Pick one has a single winner: whichever of tacos, ramen and pizza the
 * visitor puts highest (checked in `samples.test.ts`).
 */
export const SAMPLE_LISTS: readonly SampleDef[] = [
  {
    key: 'lunch',
    name: 'Team lunch',
    settings: { mode: 'pickOne', offerNarrowDown: false },
    items: [
      ['Tacos', 'tacos'],
      ['Sushi', 'sushi'],
      ['Ramen', 'ramen'],
      ['Pizza', 'pizza'],
      ['Salad bowl', 'salad'],
      ['Burgers', 'burgers'],
    ],
    people: [
      {
        id: 'sample-sam',
        name: 'Sam (sample)',
        ranked: ['pizza', 'tacos', 'ramen', 'sushi', 'salad', 'burgers'],
      },
      {
        id: 'sample-priya',
        name: 'Priya (sample)',
        ranked: ['burgers', 'ramen', 'pizza', 'tacos', 'salad', 'sushi'],
      },
      {
        id: 'sample-jo',
        name: 'Jo (sample)',
        ranked: ['tacos', 'ramen', 'pizza', 'burgers', 'sushi', 'salad'],
      },
    ],
  },
  {
    key: 'pizza',
    name: 'Pizza toppings',
    settings: { offerNarrowDown: false },
    items: [
      ['Pepperoni', 'pepperoni'],
      ['Mushrooms', 'mushrooms'],
      ['Pineapple', 'pineapple'],
      ['Olives', 'olives'],
      ['Basil', 'basil'],
      ['Peppers', 'peppers'],
      ['Onions', 'onions'],
      ['Sausage', 'sausage'],
    ],
    people: [],
  },
];

export const samplePicture = (name: string) => `/samples/${name}.webp`;
