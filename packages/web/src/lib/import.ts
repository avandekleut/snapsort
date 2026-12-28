import { LIMITS } from 'shared';
import type { NewItem } from './lists';

const LABEL_HEADERS = ['name', 'label', 'title', 'item'];
const QUANTITY_HEADERS = ['quantity', 'qty', 'copies', 'count', 'amount'];
const IMAGE_HEADERS = ['image', 'image url', 'img', 'picture', 'photo', 'url'];

const looksLikeImage = (value: string) =>
  /^https?:\/\/\S+$/i.test(value) || /^data:image\//i.test(value);

/** One item per line. A line may end with an image link. */
export function parseLines(text: string): NewItem[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = /^(.*?)[\s,\t|]+(https?:\/\/\S+)$/i.exec(line);
      if (match?.[1]) return { label: match[1].trim(), image: match[2] };
      if (looksLikeImage(line))
        return { label: line.split('/').pop() ?? line, image: line };
      return { label: line };
    });
}

/**
 * Rows from a spreadsheet. If the first row is a header, it picks the name,
 * quantity (copies) and image columns from it, and keeps every other column
 * with a heading as a detail (category, set number...); otherwise the first column is the name and any
 * column of links is the image.
 */
export function parseRows(rows: unknown[][]): NewItem[] {
  const cells = rows
    .map((row) => row.map((cell) => (cell == null ? '' : String(cell).trim())))
    .filter((row) => row.some(Boolean));
  if (cells.length === 0) return [];

  const header = cells[0]!.map((cell) => cell.toLowerCase());
  // An exact heading first ("Name"), then one ending in it ("Set Name").
  let labelColumn = header.findIndex((cell) => LABEL_HEADERS.includes(cell));
  if (labelColumn === -1)
    labelColumn = header.findIndex((cell) => /\bname$/.test(cell));
  let imageColumn = header.findIndex((cell) => IMAGE_HEADERS.includes(cell));
  const quantityColumn = header.findIndex((cell) =>
    QUANTITY_HEADERS.includes(cell),
  );
  const hasHeader =
    labelColumn !== -1 || imageColumn !== -1 || quantityColumn !== -1;
  const body = hasHeader ? cells.slice(1) : cells;

  if (imageColumn === -1) {
    const width = Math.max(...body.map((row) => row.length));
    for (let column = 0; column < width; column++) {
      const values = body.map((row) => row[column] ?? '').filter(Boolean);
      if (values.length > 0 && values.every(looksLikeImage)) {
        imageColumn = column;
        break;
      }
    }
  }
  if (labelColumn === -1) {
    labelColumn = body[0]!.findIndex((_, column) => column !== imageColumn);
    if (labelColumn === -1) labelColumn = 0;
  }

  const detailColumns = hasHeader
    ? cells[0]!
        .map((title, column) => ({ title, column }))
        .filter(
          ({ title, column }) =>
            title &&
            column !== labelColumn &&
            column !== imageColumn &&
            column !== quantityColumn &&
            // Other counts ("Total Quantity", "Quantity Per Lot") repeat the
            // copies in another form.
            (quantityColumn === -1 ||
              !QUANTITY_HEADERS.some((word) =>
                title.toLowerCase().split(/\W+/).includes(word),
              )),
        )
    : [];

  return body
    .map((row) => {
      const image = imageColumn === -1 ? '' : (row[imageColumn] ?? '');
      const label = row[labelColumn] || image.split('/').pop() || '';
      const item: NewItem = image ? { label, image } : { label };
      const copies =
        quantityColumn === -1 ? NaN : Math.floor(Number(row[quantityColumn]));
      if (copies >= 1) item.copies = Math.min(copies, LIMITS.copiesPerItem);
      const details = Object.fromEntries(
        detailColumns
          .filter(({ column }) => row[column])
          .slice(0, LIMITS.detailsPerItem)
          .map(({ title, column }) => [
            title.slice(0, LIMITS.detailKey),
            (row[column] as string).slice(0, LIMITS.detailValue),
          ]),
      );
      if (Object.keys(details).length > 0) item.details = details;
      return item;
    })
    .filter((item) => item.label);
}

export async function parseFile(file: File): Promise<NewItem[]> {
  if (/\.(txt|md)$/i.test(file.name)) return parseLines(await file.text());
  const XLSX = await import('xlsx');
  const book = XLSX.read(await file.arrayBuffer());
  const sheet = book.Sheets[book.SheetNames[0]!]!;
  return parseRows(XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 }));
}
