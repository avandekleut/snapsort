import { useState } from 'react';
import { ItemImport } from '@/components/item-import';
import { Sheet } from '@/components/sheet';
import { Button } from '@/components/ui/button';
import { messageOf } from '@/lib/api';
import type { NewItem } from '@/lib/lists';

/** Add many items from a spreadsheet. Stays open until they are saved. */
export function ImportSheet({
  onAdd,
  onPhotos,
  onClose,
}: {
  onAdd: (items: NewItem[]) => Promise<void>;
  /** Photos were dropped here: they are added the same way as picked ones. */
  onPhotos: (files: File[]) => void;
  onClose: () => void;
}) {
  const [items, setItems] = useState<NewItem[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setAdding(true);
    setError(null);
    try {
      await onAdd(items);
      onClose();
    } catch (e) {
      setError(messageOf(e));
      setAdding(false);
    }
  }

  return (
    <Sheet title="Import a spreadsheet" onClose={onClose}>
      <ItemImport onChange={setItems} onPhotos={onPhotos} />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          size="lg"
          disabled={items.length === 0 || adding}
          onClick={() => void add()}
        >
          {adding
            ? 'Adding…'
            : items.length > 0
              ? `Add ${items.length} item${items.length === 1 ? '' : 's'}`
              : 'Add'}
        </Button>
      </div>
    </Sheet>
  );
}
