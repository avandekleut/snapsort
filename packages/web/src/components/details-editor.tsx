import { Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  isBlankField,
  pastedFields,
  suggestKeys,
  type Field,
} from '@/lib/detail-fields';
import { LIMITS } from 'shared';

export type Row = Field & { id: number };

let nextId = 0;
export const newRow = (key = '', value = ''): Row => ({
  id: nextId++,
  key,
  value,
});

/**
 * An item's details, a row each: name, value, remove. Return in a value moves
 * to the next row (adding one at the end); in an empty last row it saves like
 * any field. Names other items use are offered under the name being typed.
 */
export function DetailsEditor({
  rows,
  known,
  onChange,
}: {
  rows: Row[];
  /** Names the list's other items use. */
  known: string[];
  onChange: (rows: Row[]) => void;
}) {
  // The row whose suggestions show: the last name field used. Not cleared on
  // blur, which would move what is under a finger before its tap lands.
  const [active, setActive] = useState<number | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const ref = (name: string) => (el: HTMLInputElement | null) => {
    if (el) inputs.current.set(name, el);
    else inputs.current.delete(name);
  };
  // Focus must move within the tap or keypress, or a phone drops the keyboard.
  const focus = (name: string) => inputs.current.get(name)?.focus();

  const full = rows.length >= LIMITS.detailsPerItem;
  const set = (id: number, change: Partial<Field>) =>
    onChange(rows.map((r) => (r.id === id ? { ...r, ...change } : r)));

  function add() {
    if (full) return;
    const row = newRow();
    flushSync(() => onChange([...rows, row]));
    focus(`key:${row.id}`);
  }

  function paste(e: React.ClipboardEvent<HTMLInputElement>, index: number) {
    const fields = pastedFields(e.clipboardData.getData('text/plain'));
    if (!fields) return;
    e.preventDefault();
    // An empty row is filled; one with something in it is left as it was.
    const from = isBlankField(rows[index]!) ? index : index + 1;
    const added = fields.map((f) => newRow(f.key, f.value));
    const next = [
      ...rows.slice(0, from),
      ...added,
      ...rows.slice(index + 1),
    ].slice(0, LIMITS.detailsPerItem);
    flushSync(() => onChange(next));
    const last = next[Math.min(from + added.length, next.length) - 1];
    if (last) focus(`value:${last.id}`);
  }

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">Details</legend>
      {rows.map((row, i) => {
        const n = i + 1;
        const key = row.key.trim();
        const repeats =
          key !== '' && rows.slice(0, i).some((r) => r.key.trim() === key);
        const suggestions =
          active === row.id ? suggestKeys(known, rows, i) : [];
        return (
          <div key={row.id} data-detail-row className="flex flex-col gap-1">
            <div className="flex items-center gap-1.5">
              <Input
                ref={ref(`key:${row.id}`)}
                className="h-11 min-w-0 flex-[2] text-base"
                aria-label={`Detail ${n} name`}
                placeholder="Name"
                autoComplete="off"
                enterKeyHint="next"
                maxLength={LIMITS.detailKey}
                value={row.key}
                onFocus={() => setActive(row.id)}
                onChange={(e) => set(row.id, { key: e.target.value })}
                onPaste={(e) => paste(e, i)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                  if (isBlankField(row)) return;
                  e.preventDefault();
                  focus(`value:${row.id}`);
                }}
              />
              <Input
                ref={ref(`value:${row.id}`)}
                className="h-11 min-w-0 flex-[3] text-base"
                aria-label={`Detail ${n} value`}
                placeholder="Value"
                autoComplete="off"
                enterKeyHint="next"
                maxLength={LIMITS.detailValue}
                value={row.value}
                onFocus={() => {
                  if (active !== row.id) setActive(null);
                }}
                onChange={(e) => set(row.id, { value: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                  const next = rows[i + 1];
                  // Nothing typed at the end: Return saves, as elsewhere.
                  if (!next && (isBlankField(row) || full)) return;
                  e.preventDefault();
                  if (next) focus(`key:${next.id}`);
                  else add();
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11 shrink-0 text-muted-foreground"
                aria-label={`Remove ${key || `detail ${n}`}`}
                onClick={() => onChange(rows.filter((r) => r.id !== row.id))}
              >
                <X />
              </Button>
            </div>
            {suggestions.length > 0 && (
              <div
                role="group"
                aria-label="Names used in this list"
                className="flex flex-wrap gap-1.5"
              >
                {suggestions.map((name) => (
                  <Button
                    key={name}
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-9 max-w-full rounded-full"
                    tabIndex={-1}
                    // Keeps the field focused (and a phone's keyboard up).
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      flushSync(() => set(row.id, { key: name }));
                      setActive(null);
                      focus(`value:${row.id}`);
                    }}
                  >
                    <span className="truncate">{name}</span>
                  </Button>
                ))}
              </div>
            )}
            {repeats && (
              <p className="text-xs text-muted-foreground">
                “{key}” is above too: only this value is kept.
              </p>
            )}
          </div>
        );
      })}
      {!full && (
        <Button
          type="button"
          variant="ghost"
          className="h-11 self-start px-3"
          onClick={add}
        >
          <Plus /> Add detail
        </Button>
      )}
    </fieldset>
  );
}
