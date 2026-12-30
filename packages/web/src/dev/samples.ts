import { createList, deleteListNow, type NewItem } from '@/lib/lists';

export interface SampleList {
  name: string;
  items: NewItem[];
  offerNarrowDown: boolean;
}

/** A long list (60 cities), to try narrowing down before ranking. */
export const CITIES: NewItem[] = [
  'Amsterdam',
  'Athens',
  'Auckland',
  'Bangkok',
  'Barcelona',
  'Beijing',
  'Berlin',
  'Bogotá',
  'Boston',
  'Budapest',
  'Buenos Aires',
  'Cairo',
  'Cape Town',
  'Chicago',
  'Copenhagen',
  'Delhi',
  'Dubai',
  'Dublin',
  'Edinburgh',
  'Florence',
  'Hanoi',
  'Havana',
  'Helsinki',
  'Hong Kong',
  'Istanbul',
  'Jakarta',
  'Kyoto',
  'Lagos',
  'Lima',
  'Lisbon',
  'London',
  'Los Angeles',
  'Madrid',
  'Marrakesh',
  'Melbourne',
  'Mexico City',
  'Montréal',
  'Mumbai',
  'Nairobi',
  'New York',
  'Oslo',
  'Paris',
  'Prague',
  'Quebec City',
  'Reykjavík',
  'Rio de Janeiro',
  'Rome',
  'San Francisco',
  'Santiago',
  'Seoul',
  'Singapore',
  'Stockholm',
  'Sydney',
  'Taipei',
  'Tokyo',
  'Toronto',
  'Vancouver',
  'Vienna',
  'Warsaw',
  'Zürich',
].map((label) => ({ label }));

export const sampleLists: SampleList[] = [
  { name: 'Cities to visit (sample)', items: CITIES, offerNarrowDown: true },
  {
    name: 'Weekend plans (sample)',
    items: [
      'Hike',
      'Board games',
      'Movie night',
      'Brunch',
      'Bike ride',
      'Museum',
      'Baking',
      'Pottery class',
    ].map((label) => ({ label })),
    offerNarrowDown: false,
  },
];

/**
 * Create the sample lists. Samples that already exist (same name) are deleted
 * and created again, so pressing the button twice never duplicates them.
 */
export async function loadSampleLists(
  existing: { id: string; name: string }[],
) {
  const names = new Set(sampleLists.map((s) => s.name));
  for (const list of existing)
    if (names.has(list.name)) await deleteListNow(list.id);
  // Newest first in the home list, so create in reverse to keep this order.
  for (const s of [...sampleLists].reverse())
    await createList(s.name, s.items, { offerNarrowDown: s.offerNarrowDown });
}
