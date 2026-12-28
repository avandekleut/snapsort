import { useNavigate } from '@tanstack/react-router';
import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ListRules } from '@/components/people-section';
import { Toggle } from '@/components/settings-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  deleteList,
  deleteListNow,
  finishDelete,
  renameList,
  restoreSnapshot,
  setSidebar,
  showsSidebar,
  updateSettings,
  type List,
} from '@/lib/lists';
import { usePeople } from '@/lib/people';
import { showToast } from '@/lib/toast';

/** The Settings tab (owner only): name, joining, ranking settings, re-sort and delete. */
export function SettingsTab({ list }: { list: List }) {
  const navigate = useNavigate();
  const [name, setName] = useState<string | null>(null);
  const people = usePeople(list.id);
  // Unknown until the people load: ask rather than guess nobody joined.
  const others = people.data?.members.length;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync the name field when the list's name changes elsewhere.
  const listName = list.name;
  useEffect(() => setName(null), [listName]);

  function commitName() {
    const next = (name ?? list.name).trim();
    setName(null);
    if (next && next !== list.name) renameList(list.id, next);
  }

  /**
   * Others joined: their rankings and access go too, so ask first and delete
   * for good. Just the owner: deleted at once, and the server's copy waits
   * until the toast can no longer undo it.
   */
  function removeList() {
    if (others !== 0) {
      setError(null);
      setConfirming(true);
      return;
    }
    const before = deleteList(list.id);
    void navigate({ to: '/' });
    if (before)
      showToast({
        message: `Deleted ${before.list.name}`,
        undo: () => restoreSnapshot(before),
        onDone: () => void finishDelete(before),
      });
  }

  async function confirmRemove() {
    setBusy(true);
    setError(null);
    try {
      await deleteListNow(list.id);
      setConfirming(false);
      void navigate({ to: '/' });
      showToast({ message: `Deleted ${list.name}` });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t delete the list.');
    } finally {
      setBusy(false);
    }
  }

  const lose =
    others === undefined
      ? 'Everyone on it loses their rankings and the list.'
      : `${others === 1 ? '1 person loses their ranking' : `${others} people lose their rankings`} and the list.`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <label htmlFor="list-name" className="text-sm font-medium">
          List name
        </label>
        <Input
          id="list-name"
          className="h-12 text-base"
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
      </div>

      <ListRules list={list} />

      <Toggle
        label="Show the ranked list while ranking"
        hint="Beside the questions on larger screens; a “ranked” button on phones. Only for you: everyone chooses their own."
        checked={showsSidebar(list)}
        onChange={(on) => setSidebar(list.id, on)}
      />

      <Toggle
        label="Let people order by dragging"
        hint="Adds “or order them yourself” on the Ranking tab, to skip the comparisons and drag the items into place."
        checked={list.settings.dragToOrder}
        onChange={(dragToOrder) => updateSettings(list.id, { dragToOrder })}
      />

      <div className="flex flex-col gap-2 border-t pt-4">
        <Button
          variant="destructive"
          className="h-11 self-start px-3"
          onClick={removeList}
        >
          <Trash2 /> Delete list
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        title={`Delete ${list.name}?`}
        confirmLabel="Delete"
        busy={busy}
        error={error}
        onConfirm={() => void confirmRemove()}
        onClose={() => setConfirming(false)}
      >
        <p>
          {lose}
          {list.settings.resultsShared &&
            ' They can no longer see the results.'}{' '}
          This can’t be undone.
        </p>
      </ConfirmDialog>
    </div>
  );
}
