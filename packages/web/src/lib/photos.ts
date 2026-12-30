/**
 * What photos added together are called: the name typed for each, or else its
 * place among them ("Photo 3"). Never the file name, which is usually a camera
 * number.
 */
export const photoLabels = (names: readonly string[]): string[] =>
  names.map((name, i) => name.trim() || `Photo ${i + 1}`);
