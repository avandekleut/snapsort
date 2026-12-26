import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { ItemEntry } from '@/components/item-entry';
import { Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import { createList, PASS_THRESHOLD, type NewItem } from '@/lib/lists';

export function NewListPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [items, setItems] = useState<NewItem[]>([]);
  const [pass, setPass] = useState<boolean | null>(null);
  const passOn = pass ?? items.length > PASS_THRESHOLD;

  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setCreating(true);
    setError(null);
    try {
      const list = await createList(name.trim() || 'Untitled list', items, {
        offerNarrowDown: passOn,
      });
      void navigate({ to: '/lists/$listId/rank', params: { listId: list.id } });
    } catch (e) {
      setError(messageOf(e));
      setCreating(false);
    }
  }

  return (
    <main className="flex flex-col gap-5 py-4">
      <h1 className="text-2xl font-semibold tracking-tight">New list</h1>
      <Input
        autoFocus
        placeholder="What are you ranking?"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <ItemEntry onChange={setItems} />

      {items.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">
            {items.length} items
          </h2>
          <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto rounded-lg border bg-card p-2">
            {items.map((item, i) => (
              <li
                key={i}
                className="flex items-center gap-3 px-1 py-0.5 text-sm"
              >
                <Thumb item={item} />
                <span className="truncate">{item.label}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {items.length > 2 && (
        <label className="flex cursor-pointer items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-primary"
            checked={passOn}
            onChange={(e) => setPass(e.target.checked)}
          />
          <span>
            Offer to narrow the list down before ranking
            <span className="block text-muted-foreground">
              Recommended for lists over {PASS_THRESHOLD} items. Items you skip
              stay on the list but aren’t ranked.
            </span>
          </span>
        </label>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          size="lg"
          disabled={items.length < 2 || creating}
          onClick={() => void create()}
        >
          {creating ? 'Creating…' : 'Start ranking'}
        </Button>
      </div>
    </main>
  );
}
