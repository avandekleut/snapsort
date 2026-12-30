/**
 * What a paste into the add field should do: `native` fills the field as
 * usual, `lines` adds one item per line, `images` adds the pasted pictures.
 */
export function pasteKind(
  text: string,
  imageNames: readonly string[],
): 'native' | 'lines' | 'images' {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  // A copied picture may bring its address or file name along; a copied
  // spreadsheet range brings a picture of itself along, and means its text.
  if (
    imageNames.length > 0 &&
    lines.every(
      (line) => imageNames.includes(line) || /^(https?|file):\S+$/i.test(line),
    )
  )
    return 'images';
  return lines.length > 1 ? 'lines' : 'native';
}
