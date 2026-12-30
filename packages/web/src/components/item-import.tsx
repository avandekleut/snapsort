import { FileSpreadsheet } from 'lucide-react';
import { useRef, useState } from 'react';
import { ColumnPicker } from '@/components/column-picker';
import { isImageFile } from '@/lib/images';
import { buildItems, readFile, type Role, type Table } from '@/lib/import';
import type { NewItem } from '@/lib/lists';
import { cn } from '@/lib/utils';

/** Pick or drop a spreadsheet or text file: each row becomes an item. */
export function ItemImport({
  onChange,
  onPhotos,
}: {
  onChange: (items: NewItem[]) => void;
  onPhotos: (files: File[]) => void;
}) {
  const [sheet, setSheet] = useState<{
    name: string;
    /** Set for a spreadsheet with a header row: the columns to assign. */
    table: Table | null;
    items: NewItem[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function setRoles(roles: Role[]) {
    if (!sheet?.table) return;
    const table = { ...sheet.table, roles };
    const items = buildItems(table.header, table.body, roles);
    setSheet({ ...sheet, table, items });
    onChange(items);
  }

  async function load(file: File) {
    setError(null);
    try {
      const read = await readFile(file);
      const table = read.kind === 'table' ? read.table : null;
      const items = table
        ? buildItems(table.header, table.body, table.roles)
        : read.kind === 'plain'
          ? read.items
          : [];
      if (items.length === 0) {
        throw new Error(`No items found in ${file.name}.`);
      }
      setSheet({ name: file.name, table, items });
      onChange(items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that file.');
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const files = [...e.dataTransfer.files];
          const photos = files.filter(isImageFile);
          if (photos.length > 0) onPhotos(photos);
          else if (files[0]) void load(files[0]);
        }}
        className={cn(
          'flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground transition-colors hover:bg-muted',
          dragging && 'border-primary bg-accent',
        )}
      >
        <FileSpreadsheet className="size-4 shrink-0" />
        <span className="min-w-0 break-words">
          {sheet
            ? `${sheet.name}: ${sheet.items.length} item${sheet.items.length === 1 ? '' : 's'} · choose another`
            : 'Choose an Excel, CSV or text file'}
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xls,.csv,.tsv,.ods,.txt"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void load(file);
          e.target.value = '';
        }}
      />
      {sheet?.table && (
        <ColumnPicker
          table={sheet.table}
          count={sheet.items.length}
          onChange={setRoles}
        />
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
