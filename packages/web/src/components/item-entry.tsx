import { ImagePlus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { ColumnPicker } from '@/components/column-picker';
import { Textarea } from '@/components/ui/input';
import {
  isImageFile,
  nameFromFile,
  prepareImage,
  previewUrls,
} from '@/lib/images';
import {
  buildItems,
  parseLines,
  readFile,
  type Role,
  type Table,
} from '@/lib/import';
import type { NewItem } from '@/lib/lists';
import { cn } from '@/lib/utils';

/**
 * Paste items one per line, or drop files: a spreadsheet or text file adds
 * its rows, and each image adds an item named after the file.
 */
export function ItemEntry({
  onChange,
}: {
  onChange: (items: NewItem[]) => void;
}) {
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState<{
    name: string;
    /** Set for a spreadsheet with a header row: the columns to assign. */
    table: Table | null;
    items: NewItem[];
  } | null>(null);
  const [images, setImages] = useState<NewItem[]>([]);
  const [saving, setSaving] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const emit = (next: {
    text?: string;
    sheet?: NewItem[];
    images?: NewItem[];
  }) =>
    onChange([
      ...(next.sheet ?? sheet?.items ?? []),
      ...(next.images ?? images),
      ...parseLines(next.text ?? text),
    ]);

  function setRoles(roles: Role[]) {
    if (!sheet?.table) return;
    const table = { ...sheet.table, roles };
    const items = buildItems(table.header, table.body, roles);
    setSheet({ ...sheet, table, items });
    emit({ sheet: items });
  }

  async function load(files: File[]) {
    setError(null);
    const imageFiles = files.filter(isImageFile);
    const sheetFile = files.find((file) => !isImageFile(file));
    try {
      let nextSheet = sheet?.items;
      if (sheetFile) {
        const read = await readFile(sheetFile);
        const table = read.kind === 'table' ? read.table : null;
        nextSheet = table
          ? buildItems(table.header, table.body, table.roles)
          : read.kind === 'plain'
            ? read.items
            : [];
        if (nextSheet.length === 0) {
          throw new Error(`No items found in ${sheetFile.name}.`);
        }
        setSheet({ name: sheetFile.name, table, items: nextSheet });
      }
      let nextImages = images;
      if (imageFiles.length > 0) {
        setSaving(imageFiles.length);
        const added: NewItem[] = [];
        for (const file of imageFiles) {
          const upload = await prepareImage(file);
          added.push({
            label: nameFromFile(file),
            upload,
            photo: previewUrls(upload),
          });
          setSaving((n) => n - 1);
        }
        nextImages = [...images, ...added];
        setImages(nextImages);
      }
      emit({ sheet: nextSheet, images: nextImages });
    } catch (e) {
      setSaving(0);
      setError(e instanceof Error ? e.message : 'Could not read that file.');
    }
  }

  /** Take one picture out of the box before the items are added. */
  function removeImage(index: number) {
    const gone = images[index];
    if (!gone) return;
    for (const url of Object.values(gone.photo ?? {})) URL.revokeObjectURL(url);
    const next = images.filter((_, i) => i !== index);
    setImages(next);
    emit({ images: next });
  }

  const summary = [
    sheet && `${sheet.name}: ${sheet.items.length} items`,
    images.length > 0 && `${images.length} images`,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-3">
      <Textarea
        value={text}
        placeholder={
          'One item per line\nAdd a link after a name to show an image'
        }
        onChange={(e) => {
          setText(e.target.value);
          emit({ text: e.target.value });
        }}
      />
      <button
        type="button"
        disabled={saving > 0}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void load([...e.dataTransfer.files]);
        }}
        className={cn(
          'flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground transition-colors hover:bg-muted disabled:cursor-wait',
          dragging && 'border-primary bg-accent',
        )}
      >
        <ImagePlus className="size-4 shrink-0" />
        <span>
          {saving > 0
            ? `Preparing ${saving} image${saving === 1 ? '' : 's'}…`
            : summary.length > 0
              ? `${summary.join(' · ')} · add more`
              : 'Upload images, or an Excel, CSV or text file'}
        </span>
      </button>
      {images.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {images.map((image, i) => (
            <li
              key={image.photo?.thumb ?? i}
              className="relative size-16 overflow-hidden rounded-md border bg-muted"
            >
              {image.photo && (
                <img
                  src={image.photo.thumb}
                  alt={image.label}
                  className="size-full object-cover"
                />
              )}
              <button
                type="button"
                aria-label={`Remove ${image.label}`}
                onClick={() => removeImage(i)}
                className="absolute right-0.5 top-0.5 flex size-6 items-center justify-center rounded-full bg-background/90 text-foreground shadow hover:bg-background"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        multiple
        accept="image/*,.xlsx,.xls,.csv,.tsv,.ods,.txt"
        className="hidden"
        onChange={(e) => {
          void load([...(e.target.files ?? [])]);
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
