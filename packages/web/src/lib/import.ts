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

export type Role = 'name' | 'copies' | 'picture' | 'detail' | 'skip';

/** A spreadsheet with a header row, ready for the person to adjust. */
export interface Table {
  /** Column titles; a blank title is shown as "Column 3". */
  header: string[];
  body: string[][];
  roles: Role[];
}

export type Sheet =
  { kind: 'table'; table: Table } | { kind: 'plain'; items: NewItem[] };

const columnTitle = (header: string[], column: number) =>
  header[column] || `Column ${column + 1}`;

const distinct = (body: string[][], column: number) =>
  new Set(body.map((row) => row[column] ?? '')).size;

const isEmpty = (body: string[][], column: number) =>
  body.every((row) => !row[column]);

/**
 * Guess what each column is for, from its heading and values. Name, Copies
 * and Picture are each given to at most one column. Columns that are empty in
 * every row, or the same in every row, start as Skip (a Name column with the
 * same value everywhere stays if it is the only candidate).
 */
export function guessRoles(header: string[], body: string[][]): Role[] {
  const lower = header.map((cell) => cell.toLowerCase());
  const width = Math.max(header.length, ...body.map((row) => row.length));
  let name = lower.findIndex((cell) => LABEL_HEADERS.includes(cell));
  if (name === -1) name = lower.findIndex((cell) => /\bname$/.test(cell));
  let picture = lower.findIndex((cell) => IMAGE_HEADERS.includes(cell));
  const copies = lower.findIndex((cell) => QUANTITY_HEADERS.includes(cell));
  if (picture === -1) {
    for (let column = 0; column < width; column++) {
      const values = body.map((row) => row[column] ?? '').filter(Boolean);
      if (values.length > 0 && values.every(looksLikeImage)) {
        picture = column;
        break;
      }
    }
  }
  if (name === -1) {
    const candidates = Array.from({ length: width }, (_, column) => column)
      .filter((column) => column !== picture && column !== copies)
      .filter((column) => !isEmpty(body, column));
    name =
      candidates.find((column) => distinct(body, column) > 1) ??
      candidates[0] ??
      -1;
  }

  return Array.from({ length: width }, (_, column): Role => {
    if (column === name) return 'name';
    if (isEmpty(body, column)) return 'skip';
    if (column === picture) return 'picture';
    if (column === copies) return 'copies';
    if (!header[column]) return 'skip';
    // Other counts ("Total Quantity", "Quantity Per Lot") repeat the copies
    // in another form.
    if (
      copies !== -1 &&
      QUANTITY_HEADERS.some((word) =>
        lower[column]!.split(/\W+/).includes(word),
      )
    )
      return 'skip';
    if (distinct(body, column) <= 1) return 'skip';
    // A column that repeats the copies row for row adds nothing.
    if (
      copies !== -1 &&
      body.every((row) => (row[column] ?? '') === (row[copies] ?? ''))
    )
      return 'skip';
    return 'detail';
  });
}

/**
 * Give a column a role. Name, Copies and Picture belong to one column each:
 * whoever held the role before becomes a Detail (never Skip, so no data
 * disappears without the person choosing it).
 */
export function setRole(roles: Role[], column: number, role: Role): Role[] {
  const exclusive = role === 'name' || role === 'copies' || role === 'picture';
  return roles.map((current, index) => {
    if (index === column) return role;
    return exclusive && current === role ? 'detail' : current;
  });
}

/** Items from the body rows, reading each column as its role says. */
export function buildItems(
  header: string[],
  body: string[][],
  roles: Role[],
): NewItem[] {
  const nameColumn = roles.indexOf('name');
  const copiesColumn = roles.indexOf('copies');
  const pictureColumn = roles.indexOf('picture');
  const detailColumns = roles
    .map((role, column) => ({ role, column }))
    .filter(({ role }) => role === 'detail')
    .map(({ column }) => ({ title: columnTitle(header, column), column }));
  if (nameColumn === -1) return [];

  return body
    .map((row) => {
      const image = pictureColumn === -1 ? '' : (row[pictureColumn] ?? '');
      const label = row[nameColumn] || image.split('/').pop() || '';
      const item: NewItem = image ? { label, image } : { label };
      const copies =
        copiesColumn === -1 ? NaN : Math.floor(Number(row[copiesColumn]));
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

/**
 * Rows from a spreadsheet. With a header row (an exact name, quantity or
 * image heading, or one ending in "name") it is a table whose columns the
 * person can reassign; otherwise the first column is the name and any column
 * of links is the picture.
 */
export function readSheet(rows: unknown[][]): Sheet {
  const cells = rows
    .map((row) => row.map((cell) => (cell == null ? '' : String(cell).trim())))
    .filter((row) => row.some(Boolean));
  if (cells.length === 0) return { kind: 'plain', items: [] };

  const lower = cells[0]!.map((cell) => cell.toLowerCase());
  const hasHeader = lower.some(
    (cell) =>
      LABEL_HEADERS.includes(cell) ||
      IMAGE_HEADERS.includes(cell) ||
      QUANTITY_HEADERS.includes(cell) ||
      /\bname$/.test(cell),
  );
  const header = hasHeader ? cells[0]! : [];
  const body = hasHeader ? cells.slice(1) : cells;
  if (!hasHeader) {
    const width = Math.max(...body.map((row) => row.length));
    let picture = -1;
    for (let column = 0; column < width; column++) {
      const values = body.map((row) => row[column] ?? '').filter(Boolean);
      if (values.length > 0 && values.every(looksLikeImage)) {
        picture = column;
        break;
      }
    }
    let name = body[0]!.findIndex((_, column) => column !== picture);
    if (name === -1) name = 0;
    const roles = Array.from({ length: width }, (_, column): Role =>
      column === name ? 'name' : column === picture ? 'picture' : 'skip',
    );
    return { kind: 'plain', items: buildItems([], body, roles) };
  }
  const width = Math.max(header.length, ...body.map((row) => row.length));
  while (header.length < width) header.push('');
  return {
    kind: 'table',
    table: { header, body, roles: guessRoles(header, body) },
  };
}

export function parseRows(rows: unknown[][]): NewItem[] {
  const sheet = readSheet(rows);
  return sheet.kind === 'plain'
    ? sheet.items
    : buildItems(sheet.table.header, sheet.table.body, sheet.table.roles);
}

export async function readFile(
  file: File,
): Promise<Sheet | { kind: 'plain'; items: NewItem[] }> {
  if (/\.(txt|md)$/i.test(file.name))
    return { kind: 'plain', items: parseLines(await file.text()) };
  const XLSX = await import('xlsx');
  const book = XLSX.read(await file.arrayBuffer());
  const sheet = book.Sheets[book.SheetNames[0]!]!;
  return readSheet(XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 }));
}
