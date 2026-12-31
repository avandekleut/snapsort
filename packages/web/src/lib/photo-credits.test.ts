import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PHOTO_CREDITS } from './photo-credits';

const path = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url));

describe('sample photo credits', () => {
  it('cover every sample photo', () => {
    const files = readdirSync(path('../../public/samples'));
    expect(PHOTO_CREDITS.map((p) => `${p.picture}.webp`).sort()).toEqual(
      files.sort(),
    );
  });

  it('match the credits file in docs', () => {
    const doc = readFileSync(
      path('../../../../docs/sample-photo-credits.md'),
      'utf8',
    ).replace(/ +/g, ' '); // Prettier pads the table's cells.
    for (const p of PHOTO_CREDITS)
      expect(doc).toContain(
        `| ${p.picture}.webp | ${p.author} | ${p.licence} | <${p.source}> |`,
      );
  });
});
