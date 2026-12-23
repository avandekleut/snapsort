import { FileSpreadsheet } from 'lucide-react';
import { useRef, useState } from 'react';
import { Textarea } from '@/components/ui/input';
import { parseFile, parseLines } from '@/lib/import';
import type { NewItem } from '@/lib/lists';
import { cn } from '@/lib/utils';

/** Paste items one per line, or drop a spreadsheet or text file. */
export function ItemEntry({
  onChange,
}: {
  onChange: (items: NewItem[]) => void;
}) {
  const [text, setText] = useState('');
  const [fileItems, setFileItems] = useState<NewItem[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const emit = (nextText: string, nextFileItems: NewItem[]) =>
    onChange([...nextFileItems, ...parseLines(nextText)]);

  async function load(file: File) {
    setError(null);
    try {
      const items = await parseFile(file);
      if (items.length === 0) throw new Error('No items found in that file.');
      setFileItems(items);
      setFileName(file.name);
      emit(text, items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that file.');
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Textarea
        value={text}
        placeholder={
          'One item per line\nAdd a link after a name to show an image'
        }
        onChange={(e) => {
          setText(e.target.value);
          emit(e.target.value, fileItems);
        }}
      />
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
          const file = e.dataTransfer.files[0];
          if (file) void load(file);
        }}
        className={cn(
          'flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground transition-colors hover:bg-muted',
          dragging && 'border-primary bg-accent',
        )}
      >
        <FileSpreadsheet className="size-4" />
        {fileName ? (
          <span>
            {fileName}: {fileItems.length} items · choose another
          </span>
        ) : (
          <span>Upload Excel, CSV or text</span>
        )}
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
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
