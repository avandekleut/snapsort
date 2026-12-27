import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { ChevronLeft, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CopiesPill } from '@/components/copies-pill';
import { ItemEditor } from '@/components/item-editor';
import { ItemEntry } from '@/components/item-entry';
import { LoadGate } from '@/components/load-gate';
import { PeopleSection } from '@/components/people-section';
import { Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import {
  addToList,
  deleteList,
  finishDelete,
  finishRemove,
  hasStarted,
  removeFromList,
  renameList,
  restoreSnapshot,
  useListState,
  type Item,
  type NewItem,
} from '@/lib/lists';
import { useMe } from '@/lib/me';
import { refreshPeople, usePeople } from '@/lib/people';
import { showError, showToast } from '@/lib/toast';
import { editRoute } from '@/router';

/**
 * Admin of a list (owner only): its name, its items and adding more. Ranking
 * the list is a separate screen.
 */
export function EditListPage() {
  const { listId } = editRoute.useParams();
  const { list, status, retry } = useListState(listId);
  const me = useMe();
  const people = usePeople(listId);
  const navigate = useNavigate();
  const [name, setName] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newItems, setNewItems] = useState<NewItem[]>([]);
  const [entryKey, setEntryKey] = useState(0);
  const [adding, setAdding] = useState(false);

  // Sync the name field when the list's name changes elsewhere.
  const listName = list?.name;
  useEffect(() => setName(null), [listName]);

  if (!list) return <LoadGate status={status} retry={retry} />;
  if (me.data && me.data.id !== list.ownerId)
    return <Navigate to="/lists/$listId" params={{ listId }} />;

  const started = hasStarted(list);
  const editing = list.items.find((i) => i.id === editingId) ?? null;

  function commitName() {
    const next = (name ?? list!.name).trim();
    setName(null);
    if (next && next !== list!.name) renameList(list!.id, next);
  }

  async function add() {
    setAdding(true);
    try {
      await addToList(list!.id, newItems);
      void refreshPeople(list!.id);
      setNewItems([]);
      setEntryKey((k) => k + 1);
    } catch (e) {
      showError(messageOf(e));
    } finally {
      setAdding(false);
    }
  }

  function remove(item: Item) {
    const before = removeFromList(list!.id, item.id);
    setEditingId(null);
    if (before)
      showToast({
        message: `Removed ${item.label}`,
        undo: () => restoreSnapshot(before),
        onDone: () => {
          void finishRemove(list!.id, item).then(() =>
            refreshPeople(list!.id),
          );
        },
      });
  }

  /** Deleted at once; the server's copy waits until the toast can no longer undo it. */
  function removeList() {
    const before = deleteList(list!.id);
    void navigate({ to: '/' });
    if (before)
      showToast({
        message: `Deleted ${before.list.name}`,
        undo: () => restoreSnapshot(before),
        onDone: () => void finishDelete(before),
      });
  }

  return (
    <main className="flex flex-col gap-6 py-2 pb-24">
      <Link
        to={started ? '/lists/$listId' : '/'}
        params={{ listId }}
        className="-ml-2 inline-flex h-11 items-center gap-1 self-start rounded-md px-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        {started ? 'Back to ranking' : 'Your lists'}
      </Link>

      <Input
        aria-label="List name"
        className="h-12 text-xl font-semibold tracking-tight"
        value={name ?? list.name}
        maxLength={120}
        onChange={(e) => setName(e.target.value)}
        onBlur={commitName}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setName(null);
            e.currentTarget.blur();
          }
        }}
      />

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

      <PeopleSection list={list} />

      {/* Running the allocation will go here. */}

      <section className="flex flex-col gap-2 border-t pt-4">
        <Button
          variant="destructive"
          className="h-11 self-start px-3"
          onClick={removeList}
        >
          <Trash2 /> Delete list
        </Button>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl justify-end px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button
            size="lg"
            disabled={!started && list.items.length < 2}
            onClick={() =>
              void navigate({
                to: started ? '/lists/$listId' : '/lists/$listId/rank',
                params: { listId },
              })
            }
          >
            {started ? 'Back to ranking' : 'Start ranking'}
          </Button>
        </div>
      </div>

      <ItemEditor
        listId={list.id}
        item={editing}
        hasOthers={(people.data?.members.length ?? 0) > 0}
        onClose={() => setEditingId(null)}
        onRemove={remove}
      />
    </main>
  );
}
