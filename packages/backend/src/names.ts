import { randomInt } from 'node:crypto';

const colours = [
  'Blue',
  'Red',
  'Green',
  'Amber',
  'Violet',
  'Teal',
  'Coral',
  'Golden',
  'Silver',
  'Scarlet',
  'Indigo',
  'Olive',
  'Crimson',
  'Azure',
  'Ivory',
  'Mint',
  'Rusty',
  'Cobalt',
  'Plum',
  'Peach',
];
const animals = [
  'Otter',
  'Fox',
  'Heron',
  'Badger',
  'Lynx',
  'Panda',
  'Falcon',
  'Walrus',
  'Gecko',
  'Moose',
  'Newt',
  'Owl',
  'Puffin',
  'Raven',
  'Seal',
  'Tiger',
  'Wombat',
  'Yak',
  'Zebra',
  'Koala',
];

/**
 * A friendly random name ("Blue Otter") not already in `taken`. With every
 * pair used (400 of them) it falls back to a number on the end.
 */
export function randomName(taken: ReadonlySet<string>): string {
  for (let i = 0; i < 30; i++) {
    const name = `${colours[randomInt(colours.length)]} ${animals[randomInt(animals.length)]}`;
    if (!taken.has(name)) return name;
  }
  const base = `${colours[randomInt(colours.length)]} ${animals[randomInt(animals.length)]}`;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}
