import { Check, Copy, Link2, Power, RefreshCw, UserMinus } from 'lucide-react';
import { useState } from 'react';
import { LIMITS, type InviteLink, type People } from 'shared';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import { copyText } from '@/lib/copy';
import type { List } from '@/lib/lists';
import {
  joinUrl,
  patchLink,
  removeLinkMembers,
  resetLink,
  useCreateLink,
} from '@/lib/people';
import { showError, showNote } from '@/lib/toast';
import { cn } from '@/lib/utils';

const DAY_MS = 24 * 3600 * 1000;
const persons = (n: number) => (n === 1 ? '1 person' : `${n} people`);

const EXPIRY = [
  { value: 'never', label: 'Never expires', days: 0 },
  { value: '1', label: 'Expires in 1 day', days: 1 },
  { value: '7', label: 'Expires in 7 days', days: 7 },
  { value: '30', label: 'Expires in 30 days', days: 30 },
] as const;

function linkMeta(l: InviteLink): string {
  const parts = [persons(l.joinCount) + ' joined'];
  if (l.maxUses) parts.push(`up to ${l.maxUses}`);
  if (l.expiresAt) {
    const gone = new Date(l.expiresAt).getTime() <= Date.now();
    parts.push(
      gone
        ? 'expired'
        : `expires ${new Date(l.expiresAt).toLocaleDateString()}`,
    );
  }
  if (!l.enabled) parts.push('turned off');
  return parts.join(' · ');
}

/** Every invite link with its own label, join count and controls, and a form for another one. */
export function LinkManager({ list, people }: { list: List; people: People }) {
  const create = useCreateLink(list.id);
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [expiry, setExpiry] = useState<string>('never');
  const [maxUses, setMaxUses] = useState('');

  async function submit() {
    const days = EXPIRY.find((e) => e.value === expiry)?.days ?? 0;
    const max = Math.round(Number(maxUses));
    try {
      const link = await create.mutateAsync({
        label: label.trim() || undefined,
        expiresAt: days
          ? new Date(Date.now() + days * DAY_MS).toISOString()
          : undefined,
        maxUses: maxUses.trim() && max > 0 ? max : undefined,
      });
      setOpen(false);
      setLabel('');
      setMaxUses('');
      setExpiry('never');
      if (await copyText(joinUrl(link.token))) showNote('Invite link copied');
    } catch (e) {
      showError(`Couldn’t make the link: ${messageOf(e)}`);
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t pt-3">
      <p className="text-xs text-muted-foreground">
        Make one link per group to see where people came from.
      </p>
      {people.links.length > 0 && (
        <ul className="flex flex-col gap-2">
          {people.links.map((l) => (
            <LinkCard key={l.id} listId={list.id} link={l} />
          ))}
        </ul>
      )}
      {open ? (
        <form
          className="flex flex-col gap-3 rounded-lg border bg-card p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label className="flex flex-col gap-1 text-sm font-medium">
            <span>
              Label{' '}
              <span className="font-normal text-muted-foreground">
                (optional, only you see it)
              </span>
            </span>
            <Input
              className="h-12 text-base"
              placeholder="Family chat"
              value={label}
              maxLength={LIMITS.linkLabel}
              onChange={(e) => setLabel(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Expires
            <select
              className="h-12 rounded-md border bg-card px-3 text-base"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
            >
              {EXPIRY.map((e) => (
                <option key={e.value} value={e.value}>
                  {e.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            <span>
              Most people{' '}
              <span className="font-normal text-muted-foreground">
                (optional)
              </span>
            </span>
            <Input
              className="h-12 w-32 text-base"
              inputMode="numeric"
              placeholder="No limit"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              className="h-11"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="lg" disabled={create.isPending}>
              Create link
            </Button>
          </div>
        </form>
      ) : (
        <Button
          variant="outline"
          className="h-11 self-start"
          onClick={() => setOpen(true)}
        >
          <Link2 /> New invite link
        </Button>
      )}
    </div>
  );
}

function LinkCard({ listId, link }: { listId: string; link: InviteLink }) {
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState<'reset' | 'remove' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = joinUrl(link.token);
  const gone =
    !!link.expiresAt && new Date(link.expiresAt).getTime() <= Date.now();
  const dead = !link.enabled || gone;

  async function act(job: () => Promise<unknown>, failed: string) {
    setBusy(true);
    try {
      await job();
    } catch (e) {
      showError(`${failed}: ${messageOf(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function confirmed() {
    setBusy(true);
    setError(null);
    try {
      if (confirm === 'reset') await resetLink(listId, link.id);
      else {
        const n = await removeLinkMembers(listId, link.id);
        showNote(`Removed ${persons(n)}`);
      }
      setConfirm(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li
      className={cn(
        'flex flex-col gap-2 rounded-lg border bg-card p-3',
        dead && 'opacity-80',
      )}
    >
      <div>
        <div className="truncate font-medium">
          {link.label ?? 'Invite link'}
        </div>
        <div className="text-xs text-muted-foreground">{linkMeta(link)}</div>
      </div>
      <input
        readOnly
        aria-label={`Link${link.label ? ` ${link.label}` : ''}`}
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="h-11 min-w-0 rounded-md border bg-muted px-3 text-sm"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          className="h-11"
          onClick={() =>
            void copyText(url).then((ok) => {
              if (!ok)
                return showError('Couldn’t copy. Select the link and copy it.');
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            })
          }
        >
          {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy link'}
        </Button>
        <Button
          variant="outline"
          className="h-11"
          disabled={busy}
          onClick={() =>
            void act(
              () => patchLink(listId, link.id, { enabled: !link.enabled }),
              'Couldn’t change the link',
            )
          }
        >
          <Power /> {link.enabled ? 'Turn off' : 'Turn on'}
        </Button>
        <Button
          variant="outline"
          className="h-11"
          disabled={busy}
          onClick={() => {
            setError(null);
            setConfirm('reset');
          }}
        >
          <RefreshCw /> New address
        </Button>
        {link.joinCount > 0 && (
          <Button
            variant="destructive"
            className="h-11"
            disabled={busy}
            onClick={() => {
              setError(null);
              setConfirm('remove');
            }}
          >
            <UserMinus /> Remove everyone from this link
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirm !== null}
        title={
          confirm === 'reset'
            ? 'Give this link a new address?'
            : `Remove everyone who joined from ${link.label ?? 'this link'}?`
        }
        confirmLabel={confirm === 'reset' ? 'Reset link' : 'Remove them'}
        busy={busy}
        error={error}
        onConfirm={() => void confirmed()}
        onClose={() => setConfirm(null)}
      >
        {confirm === 'reset' ? (
          <p>
            The old address stops working at once. People already in the list
            stay in it.
          </p>
        ) : (
          <p>
            {persons(link.joinCount)} will be removed and their rankings of this
            list deleted. This can’t be undone.
          </p>
        )}
      </ConfirmDialog>
    </li>
  );
}
