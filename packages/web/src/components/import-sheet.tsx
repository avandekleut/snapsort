import { useState } from 'react';
import { ColumnPicker } from '@/components/column-picker';
import { Sheet } from '@/components/sheet';
import { Button } from '@/components/ui/button';
import { messageOf } from '@/lib/api';
import { buildItems, importNotes, type Table } from '@/lib/import';
import type { NewItem } from '@/lib/lists';

/**
 * Say what the columns of a picked spreadsheet are for, then add its rows.
 * Stays open until they are saved.
 */
export function ImportSheet({
  name,
  initial,
  onAdd,
  onClose,
}: {
  /** The file's name. */
  name: string;
  /** The file's columns, with the guessed roles. */
  initial: Table;
  onAdd: (items: NewItem[]) => Promise<void>;
  onClose: () => void;
}) {
  const [table, setTable] = useState(initial);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const items = buildItems(table.header, table.body, table.roles);
  const notes = importNotes(table.header, table.body, table.roles);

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
      <p className="text-sm break-words text-muted-foreground">{name}</p>
      <ColumnPicker
        table={table}
        count={items.length}
        onChange={(roles) => setTable({ ...table, roles })}
      />
      {notes.length > 0 && (
        <ul role="status" className="text-sm">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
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
