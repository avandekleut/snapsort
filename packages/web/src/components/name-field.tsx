import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { LIMITS } from 'shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import { setAccountName } from '@/lib/people';
import { queryClient } from '@/lib/query';

/** The name field everyone uses: people joining a list and the owner alike. */
export function NameInput({
  value,
  onChange,
  autoFocus,
}: {
  value: string;
  onChange: (name: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <Input
      aria-label="Your name"
      className="h-12 text-base"
      value={value}
      maxLength={LIMITS.memberName}
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/**
 * The owner's name, the one everyone sees in results and the people list.
 * Saves the account name, then everything that shows names reads again.
 */
export function YourNameForm({
  initial,
  onDone,
  autoFocus,
}: {
  initial: string;
  onDone?: () => void;
  autoFocus?: boolean;
}) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = name.trim();

  async function save() {
    if (!next || next === initial) return onDone?.();
    setBusy(true);
    setError(null);
    try {
      await setAccountName(next);
      await queryClient.invalidateQueries();
      onDone?.();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <NameInput value={name} onChange={setName} autoFocus={autoFocus} />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {onDone && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={busy || !next || next === initial}>
          Save name
        </Button>
      </div>
    </form>
  );
}

/** "Blue Otter" with a pencil: opens the form in place. */
export function OwnerName({ name, hint }: { name: string; hint?: string }) {
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">Your name</span>
        <YourNameForm
          autoFocus
          initial={name}
          onDone={() => setEditing(false)}
        />
      </div>
    );
  return (
    <div className="flex items-center gap-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{name}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="size-11 shrink-0"
        aria-label="Change your name"
        onClick={() => setEditing(true)}
      >
        <Pencil />
      </Button>
    </div>
  );
}
