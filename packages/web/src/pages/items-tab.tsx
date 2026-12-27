import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { CopiesPill } from '@/components/copies-pill';
import { ItemEditor } from '@/components/item-editor';
import { ItemEntry } from '@/components/item-entry';
import { Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { messageOf } from '@/lib/api';
import {
  addToList,
  finishRemove,
  hasStarted,
  removeFromList,
  restoreSnapshot,
  type Item,
  type List,
  type NewItem,
} from '@/lib/lists';
import { refreshPeople, usePeople } from '@/lib/people';
import { showError, showToast } from '@/lib/toast';
import { cn } from '@/lib/utils';

/** The Items tab (owner only): the items, the item editor, and adding more. */
export function ItemsTab({ list }: { list: List }) {
  const listId = list.id;
  const people = usePeople(listId);
  const navigate = useNavigate();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newItems, setNewItems] = useState<NewItem[]>([]);
  const [entryKey, setEntryKey] = useState(0);
  const [adding, setAdding] = useState(false);

  const started = hasStarted(list);
  const editing = list.items.find((i) => i.id === editingId) ?? null;

  async function add() {
    setAdding(true);
    try {
      await addToList(list.id, newItems);
      void refreshPeople(list.id);
      setNewItems([]);
      setEntryKey((k) => k + 1);
    } catch (e) {
      showError(messageOf(e));
    } finally {
      setAdding(false);
    }
  }

  function remove(item: Item) {
    const before = removeFromList(list.id, item.id);
    setEditingId(null);
    if (before)
      showToast({
        message: `Removed ${item.label}`,
        undo: () => restoreSnapshot(before),
        onDone: () => {
          void finishRemove(list.id, item).then(() => refreshPeople(list.id));
        },
      });
  }

  return (
    <div className={cn('flex flex-col gap-6', !started && 'pb-20')}>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-muted-foreground">
          {list.items.length === 0
            ? 'No items yet'
            : `${list.items.length} item${list.items.length === 1 ? '' : 's'}`}
        </h2>
        {list.items.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {list.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setEditingId(item.id)}
                  aria-label={`Edit ${item.label}`}
                  className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-lg border bg-card p-2 text-left hover:bg-muted/50"
                >
                  <Thumb item={item} className="size-10 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{item.label}</span>
                    {item.details && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {Object.values(item.details).join(' · ')}
                      </span>
                    )}
                  </span>
                  <CopiesPill copies={item.copies} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Add items</h2>
        <ItemEntry key={entryKey} onChange={setNewItems} />
        <div className="flex justify-end">
          <Button
            size="lg"
            variant={newItems.length > 0 ? 'default' : 'outline'}
            disabled={newItems.length === 0 || adding}
            onClick={() => void add()}
          >
            {adding
              ? 'Adding…'
              : newItems.length > 0
                ? `Add ${newItems.length} item${newItems.length === 1 ? '' : 's'}`
                : 'Add items'}
          </Button>
        </div>
      </section>

      {!started && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 backdrop-blur">
          <div className="mx-auto flex max-w-3xl justify-end px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Button
              size="lg"
              disabled={list.items.length < 2}
              onClick={() =>
                void navigate({
                  to: '/lists/$listId/rank',
                  params: { listId },
                })
              }
            >
              Start ranking
            </Button>
          </div>
        </div>
      )}

      <ItemEditor
        listId={list.id}
        item={editing}
        hasOthers={(people.data?.members.length ?? 0) > 0}
        onClose={() => setEditingId(null)}
        onRemove={remove}
      />
    </div>
  );
}
