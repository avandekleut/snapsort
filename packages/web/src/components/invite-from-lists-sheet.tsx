import { X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { InviteCandidate } from 'shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import { sendEmailInvites } from '@/lib/people';
import { showNote } from '@/lib/toast';

/** Show a search box once the list of people gets long. */
const SEARCH_FROM = 12;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

interface Group {
  listId: string;
  listName: string;
  people: InviteCandidate[];
}

/** Candidates grouped by the list they come from, keeping the server's order (newest list first). */
function groupCandidates(candidates: InviteCandidate[]): Group[] {
  const groups: Group[] = [];
  for (const c of candidates) {
    let g = groups.find((x) => x.listId === c.listId);
    if (!g) {
      g = { listId: c.listId, listName: c.listName, people: [] };
      groups.push(g);
    }
    g.people.push(c);
  }
  return groups;
}

/**
 * "Invite people from your other lists": people the owner has on other lists,
 * grouped by list, to tick and invite. Their addresses stay on the server;
 * the sheet shows names (and an address only where the owner typed it).
 */
export function InviteFromListsSheet({
  listId,
  candidates,
  leftToday,
  onClose,
}: {
  listId: string;
  candidates: InviteCandidate[];
  leftToday: number;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = query.trim().toLowerCase();
  const groups = useMemo(
    () =>
      groupCandidates(
        candidates.filter(
          (c) =>
            !q ||
            c.name.toLowerCase().includes(q) ||
            c.listName.toLowerCase().includes(q) ||
            (c.email ?? '').toLowerCase().includes(q),
        ),
      ),
    [candidates, q],
  );

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const toggleGroup = (g: Group) =>
    setPicked((prev) => {
      const next = new Set(prev);
      const all = g.people.every((p) => next.has(p.id));
      for (const p of g.people) {
        if (all) next.delete(p.id);
        else next.add(p.id);
      }
      return next;
    });

  async function send() {
    setBusy(true);
    setError('');
    try {
      const out = await sendEmailInvites(listId, { people: [...picked] });
      const sent = out.filter((r) => r.status === 'sent').length;
      const problems = out.filter((r) => r.status !== 'sent');
      if (problems.length === 0) {
        showNote(`Invited ${sent === 1 ? '1 person' : `${sent} people`}`);
        onClose();
      } else {
        const names = problems.map((r) => r.name ?? 'Someone').join(', ');
        setError(
          `${sent > 0 ? `Invited ${sent}. ` : ''}Not sent to ${names}: ${problems[0]!.message ?? 'it failed'}.`,
        );
        setPicked(new Set());
      }
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const count = picked.size;
  return createPortal(
    <>
      <div className="fixed inset-0 z-[60] bg-black/40" onClick={onClose} />
      <section
        role="dialog"
        aria-label="Invite people from your other lists"
        className="fixed inset-x-0 bottom-0 z-[70] mx-auto flex max-h-[85dvh] max-w-xl flex-col gap-3 rounded-t-2xl border-t bg-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="text-lg font-semibold tracking-tight">
              Invite people from your other lists
            </h2>
            <p className="text-sm text-muted-foreground">
              They get the usual invite email. Their addresses stay private.
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="-mt-1 -mr-2 size-11 shrink-0"
            onClick={onClose}
            aria-label="Close"
          >
            <X />
          </Button>
        </div>
        {candidates.length >= SEARCH_FROM && (
          <Input
            type="search"
            aria-label="Search people"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
          {groups.length === 0 && (
            <p className="text-sm text-muted-foreground">Nobody matches.</p>
          )}
          {groups.map((g) => {
            const all = g.people.every((p) => picked.has(p.id));
            return (
              <div key={g.listId} className="flex flex-col">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="min-w-0 truncate text-sm font-medium">
                    {g.listName}
                  </h3>
                  <button
                    type="button"
                    className="min-h-11 shrink-0 cursor-pointer px-1 text-sm underline"
                    onClick={() => toggleGroup(g)}
                  >
                    {all ? 'Clear' : 'Select all'}
                  </button>
                </div>
                <ul className="flex flex-col">
                  {g.people.map((p) => (
                    <li key={p.id}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                        <input
                          type="checkbox"
                          className="size-5 shrink-0 accent-primary"
                          checked={picked.has(p.id)}
                          onChange={() => toggle(p.id)}
                        />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate">{p.name}</span>
                          {p.email && (
                            <span className="truncate text-xs text-muted-foreground">
                              {p.email}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {plural(leftToday, 'invite')} left today
          </span>
          <Button
            size="lg"
            disabled={busy || count === 0}
            onClick={() => void send()}
          >
            {count > 0 ? `Invite ${count}` : 'Invite'}
          </Button>
        </div>
      </section>
    </>,
    document.body,
  );
}
