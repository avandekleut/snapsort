import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import { createList } from '@/lib/lists';

/** A new list starts with just a name; its items are added on the edit screen. */
export function NewListPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setCreating(true);
    setError(null);
    try {
      const list = await createList(name.trim() || 'Untitled list', [], {
        offerNarrowDown: false,
      });
      void navigate({
        to: '/lists/$listId/items',
        params: { listId: list.id },
      });
    } catch (e) {
      setError(messageOf(e));
      setCreating(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-5 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <h1 className="text-2xl font-semibold tracking-tight">New list</h1>
      <Input
        autoFocus
        aria-label="List name"
        className="h-12 text-base"
        placeholder="What are you ranking?"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          type="submit"
          size="lg"
          className="w-full sm:w-auto"
          disabled={creating}
        >
          {creating ? 'Creating…' : 'Create list'}
        </Button>
      </div>
    </form>
  );
}
