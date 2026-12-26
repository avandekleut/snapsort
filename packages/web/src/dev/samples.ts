import { createList, deleteList, discardImages, type NewItem } from '@/lib/lists';
import legoDraft from './lego-draft-2023.json';

export interface SampleList {
  name: string;
  items: NewItem[];
  offerNarrowDown: boolean;
}

export const LEGO_DRAFT = legoDraft as NewItem[];

export const sampleLists: SampleList[] = [
  { name: 'Lego draft (2023)', items: LEGO_DRAFT, offerNarrowDown: true },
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
export function loadSampleLists(existing: { id: string; name: string }[]) {
  const names = new Set(sampleLists.map((s) => s.name));
  for (const list of existing)
    if (names.has(list.name)) {
      const gone = deleteList(list.id);
      if (gone) discardImages(gone.list.items);
    }
  // Newest first in the home list, so create in reverse to keep this order.
  for (const s of [...sampleLists].reverse())
    createList(s.name, s.items, { offerNarrowDown: s.offerNarrowDown });
}
