import { useNavigate } from '@tanstack/react-router';
import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ListRules } from '@/components/people-section';
import { Toggle } from '@/components/settings-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  deleteList,
  finishDelete,
  renameList,
  restoreSnapshot,
  setSidebar,
  showsSidebar,
  updateSettings,
  type List,
} from '@/lib/lists';
import { showToast } from '@/lib/toast';

/** The Settings tab (owner only): name, joining, ranking settings, re-sort and delete. */
export function SettingsTab({ list }: { list: List }) {
  const navigate = useNavigate();
  const [name, setName] = useState<string | null>(null);

  // Sync the name field when the list's name changes elsewhere.
  const listName = list.name;
  useEffect(() => setName(null), [listName]);

  function commitName() {
    const next = (name ?? list.name).trim();
    setName(null);
    if (next && next !== list.name) renameList(list.id, next);
  }

  /** Deleted at once; the server's copy waits until the toast can no longer undo it. */
  function removeList() {
    const before = deleteList(list.id);
    void navigate({ to: '/' });
    if (before)
      showToast({
        message: `Deleted ${before.list.name}`,
        undo: () => restoreSnapshot(before),
        onDone: () => void finishDelete(before),
      });
  }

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
    </div>
  );
}
