import { Link } from '@tanstack/react-router';
import {
  Check,
  Copy,
  FlaskConical,
  Link2,
  Mail,
  Pencil,
  Power,
  RefreshCw,
  UserMinus,
  Users,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  LIMITS,
  type EmailInviteResult,
  type InviteLink,
  type JoinMode,
  type NarrowDown,
  type Person,
  type People,
} from 'shared';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { SignInForm } from '@/components/sign-in-form';
import { Segmented } from '@/components/segmented';
import { OwnerName } from '@/components/name-field';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import { setNarrowDown, updateSettings, type List } from '@/lib/lists';
import { listKey, meKey, queryClient } from '@/lib/query';
import {
  addTestPeople,
  joinUrl,
  patchLink,
  removeLinkMembers,
  removeMember,
  renameMember,
  resetLink,
  sendEmailInvites,
  setAccountName,
  useCreateLink,
  useInviteCandidates,
  usePeople,
  useTypedAddresses,
} from '@/lib/people';
import { InviteFromListsSheet } from '@/components/invite-from-lists-sheet';
import { useMe } from '@/lib/me';
import { showError, showNote } from '@/lib/toast';
import { cn } from '@/lib/utils';

const DAY_MS = 24 * 3600 * 1000;

/** Copy to the clipboard, also on pages without the clipboard API (plain http on a LAN address). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    box.style.position = 'fixed';
    box.style.opacity = '0';
    document.body.append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok;
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const persons = (n: number) => (n === 1 ? '1 person' : `${n} people`);

/** The People tab (owner only): who can rank this list, how they get in, and how far they are. */
export function PeopleSection({ list }: { list: List }) {
  const people = usePeople(list.id);
  return (
    <section aria-label="People" className="flex flex-col gap-5">
      {people.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : people.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2 text-sm">
          <p className="text-destructive">{messageOf(people.error)}</p>
          <Button variant="outline" onClick={() => void people.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <>
          <PeopleList list={list} people={people.data} />
          {people.data.ownerHasEmail ? (
            <>
              <InviteLinks list={list} people={people.data} />
              <EmailInvites list={list} people={people.data} />
            </>
          ) : (
            <AddEmailCard
              onSignedIn={() => {
                void people.refetch();
                void queryClient.invalidateQueries({ queryKey: meKey });
                void queryClient.invalidateQueries({
                  queryKey: listKey(list.id),
                });
              }}
            />
          )}
          {(import.meta.env.DEV || import.meta.env.VITE_SAMPLES === '1') && (
            <AddTestPeople listId={list.id} />
          )}
        </>
      )}
    </section>
  );
}

/** A guest can't share a list: their email is what keeps it (and everyone's rankings) safe. */
function AddEmailCard({ onSignedIn }: { onSignedIn: () => void }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <SignInForm
        heading="Add your email to share this list"
        subline="So you and everyone you invite don't lose it."
        sendLabel="Email me a link and a code"
        mergeNote
        onSignedIn={onSignedIn}
      />
    </div>
  );
}

/** Dev builds only: made-up people for trying out a shared list. */
function AddTestPeople({ listId }: { listId: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      className="self-start"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        addTestPeople(listId)
          .catch((e: unknown) => showError(messageOf(e)))
          .finally(() => setBusy(false));
      }}
    >
      <FlaskConical /> Add test people
    </Button>
  );
}

export function Sub({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {children}
    </div>
  );
}

// ---- Who is in ----

function progressText(p: Person['progress']): string {
  const parts = [
    !p.started ? 'not started' : p.done ? 'done' : `${p.percent}%`,
  ];
  if (p.newItems > 0)
    parts.push(
      `${p.newItems} new ${p.newItems === 1 ? 'item' : 'items'} to place`,
    );
  return parts.join(' · ');
}

function via(p: Person): string {
  const v = p.joinedVia;
  if (v.type === 'email')
    return v.address ? `via email to ${v.address}` : 'via your other lists';
  return v.label ? `via ${v.label}` : 'via an invite link';
}

function PeopleList({ list, people }: { list: List; people: People }) {
  const [removing, setRemoving] = useState<Person | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmRemove() {
    if (!removing) return;
    setBusy(true);
    setError(null);
    try {
      await removeMember(list.id, removing.userId);
      setRemoving(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sub
      title={
        people.members.length === 0
          ? 'Just you'
          : `${persons(people.members.length + 1)}, including you`
      }
    >
      <ul className="flex flex-col gap-1.5">
        <li className="flex min-h-14 flex-col justify-center rounded-lg border bg-card py-1 pr-1 pl-3">
          <OwnerName
            name={people.owner.name ?? 'You'}
            hint={`You · ${
              people.owner.ranking && people.owner.progress
                ? progressText(people.owner.progress)
                : 'not ranking'
            }`}
          />
        </li>
        {people.members.map((m) => (
          <PersonRow
            key={m.userId}
            listId={list.id}
            person={m}
            onRemove={() => {
              setError(null);
              setRemoving(m);
            }}
          />
        ))}
      </ul>
      {people.members.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {people.ownerHasEmail
            ? 'Nobody else yet. Share an invite link below.'
            : 'Nobody else yet.'}
        </p>
      )}
      <ConfirmDialog
        open={!!removing}
        title={`Remove ${removing?.name ?? ''}?`}
        confirmLabel="Remove"
        busy={busy}
        error={error}
        onConfirm={() => void confirmRemove()}
        onClose={() => setRemoving(null)}
      >
        <p>Their ranking of this list is deleted. This can’t be undone.</p>
        <p className="text-muted-foreground">
          They can join again while an invite link they have still works.
        </p>
      </ConfirmDialog>
    </Sub>
  );
}

function PersonRow({
  listId,
  person,
  onRemove,
}: {
  listId: string;
  person: Person;
  onRemove: () => void;
}) {
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const editing = name !== null;

  async function save() {
    const next = (name ?? '').trim();
    if (!next || next === person.name) return setName(null);
    setBusy(true);
    try {
      await renameMember(listId, person.userId, next);
      setName(null);
    } catch (e) {
      showError(`Couldn’t rename: ${messageOf(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex min-h-14 items-center gap-2 rounded-lg border bg-card py-1 pr-1 pl-3">
      {editing ? (
        <form
          className="flex min-w-0 flex-1 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Input
            autoFocus
            aria-label={`New name for ${person.name}`}
            className="h-11 min-w-0 flex-1 text-base"
            value={name}
            maxLength={LIMITS.memberName}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setName(null)}
          />
          <Button
            type="button"
            variant="ghost"
            className="h-11"
            onClick={() => setName(null)}
          >
            Cancel
          </Button>
          <Button type="submit" className="h-11" disabled={busy}>
            Save
          </Button>
        </form>
      ) : (
        <>
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{person.name}</div>
            <div className="truncate text-xs text-muted-foreground">
              {via(person)} · {progressText(person.progress)}
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label={`Rename ${person.name}`}
            onClick={() => setName(person.name)}
          >
            <Pencil />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label={`Remove ${person.name}`}
            onClick={onRemove}
          >
            <UserMinus />
          </Button>
        </>
      )}
    </li>
  );
}

// ---- Invite links ----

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

function InviteLinks({ list, people }: { list: List; people: People }) {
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
    <Sub
      title="Invite links"
      hint="Anyone with a link can join and rank. Make one per group to see where people came from."
    >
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
    </Sub>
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

// ---- Email invites ----

function EmailInvites({ list, people }: { list: List; people: People }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<EmailInviteResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const me = useMe();
  const typed = useTypedAddresses(list.id, people.ownerHasEmail);
  const candidates = useInviteCandidates(list.id, people.ownerHasEmail);

  const addresses = text.split(/[\s,;]+/).filter(Boolean);
  // Addresses typed before that match what is being typed now (the last word).
  const partial = (text.split(/[\s,;]+/).pop() ?? '').toLowerCase();
  const suggestions =
    partial.length >= 2
      ? (typed.data ?? [])
          .filter((a) => a.startsWith(partial) && a !== partial)
          .filter((a) => !addresses.slice(0, -1).includes(a))
          .slice(0, 4)
      : [];
  const accept = (address: string) =>
    setText(text.slice(0, text.length - partial.length) + address + '\n');

  async function send() {
    setBusy(true);
    setError(null);
    setResults(null);
    try {
      const out = await sendEmailInvites(list.id, { emails: addresses });
      setResults(out);
      if (out.every((r) => r.status === 'sent')) setText('');
      else
        setText(
          out
            .filter((r) => r.status !== 'sent' && r.address)
            .map((r) => r.address)
            .join('\n'),
        );
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const word = {
    sent: 'sent',
    failed: 'failed to send',
    invalid: 'not an email address',
    limit: 'not sent: daily limit reached',
  } as const;

  return (
    <Sub
      title="Invite by email"
      hint="Each email holds one personal link. It never signs anyone in."
    >
      {!people.ownerHasEmail ? (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
          To invite by email, confirm your own email address first.{' '}
          <Link to="/account" className="underline">
            Sign in
          </Link>
        </p>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Your name in the email
            <AccountName initial={me.data?.name ?? ''} />
          </label>
          {(candidates.data?.length ?? 0) > 0 && (
            <div>
              <Button
                variant="outline"
                className="w-full sm:w-auto"
                onClick={() => setSheet(true)}
              >
                <Users /> Invite people from your other lists
              </Button>
            </div>
          )}
          <Textarea
            aria-label="Email addresses"
            className="min-h-24 text-base"
            placeholder={'One address per line,\nor paste a column'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {suggestions.length > 0 && (
            <ul
              aria-label="Addresses you used before"
              className="flex flex-col overflow-hidden rounded-lg border"
            >
              {suggestions.map((a) => (
                <li key={a} className="border-b last:border-b-0">
                  <button
                    type="button"
                    className="flex min-h-11 w-full cursor-pointer items-center px-3 text-left text-sm hover:bg-accent"
                    onClick={() => accept(a)}
                  >
                    <span className="truncate">{a}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              {plural(people.emailInvitesLeftToday, 'invite')} left today
            </span>
            <Button
              size="lg"
              disabled={busy || addresses.length === 0}
              onClick={() => void send()}
            >
              <Mail />{' '}
              {addresses.length > 0
                ? `Send ${plural(addresses.length, 'invite')}`
                : 'Send invites'}
            </Button>
          </div>
          {sheet && candidates.data && (
            <InviteFromListsSheet
              listId={list.id}
              candidates={candidates.data}
              leftToday={people.emailInvitesLeftToday}
              onClose={() => setSheet(false)}
            />
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {results && (
        <ul aria-label="Results" className="flex flex-col gap-1 text-sm">
          {results.map((r) => (
            <li
              key={r.address ?? r.name}
              className={r.status === 'sent' ? '' : 'text-destructive'}
            >
              {r.address ?? r.name}: {word[r.status]}
            </li>
          ))}
        </ul>
      )}
      {people.emailInvites.length > 0 && (
        <ul aria-label="Email invites sent" className="flex flex-col gap-1">
          {people.emailInvites.map((i) => (
            <li
              key={i.id}
              className="flex items-center justify-between gap-3 text-sm"
            >
              <span className="truncate">{i.name ?? i.address}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {i.joinedAt ? 'joined' : 'not joined yet'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Sub>
  );
}

/** The name invitees see as the sender. Saves when you leave the field. */
function AccountName({ initial }: { initial: string }) {
  const [name, setName] = useState<string | null>(null);
  return (
    <Input
      className="h-12 text-base"
      value={name ?? initial}
      maxLength={LIMITS.memberName}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => {
        if (name === null || !name.trim() || name.trim() === initial)
          return setName(null);
        setAccountName(name.trim())
          .then(() => queryClient.invalidateQueries({ queryKey: meKey }))
          .then(() => setName(null))
          .catch((e: unknown) => showError(`Couldn’t save: ${messageOf(e)}`));
      }}
    />
  );
}

// ---- Rules ----

/** Who can join, whether the owner ranks, narrow-down: shown on the Settings tab. */
export function ListRules({ list }: { list: List }) {
  const s = list.settings;
  return (
    <>
      <Sub
        title="Who can join"
        hint={
          s.joinMode === 'email'
            ? 'People confirm an email address (a code we send) before they join.'
            : 'No sign-in needed. They get a random name they can change.'
        }
      >
        <Segmented<JoinMode>
          label="Who can join"
          value={s.joinMode}
          options={[
            { value: 'anyone', label: 'Anyone with the link' },
            { value: 'email', label: 'Confirmed email required' },
          ]}
          onChange={(joinMode) => updateSettings(list.id, { joinMode })}
        />
      </Sub>

      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-5 shrink-0 accent-primary"
          checked={s.ownerRanks}
          onChange={(e) =>
            updateSettings(list.id, { ownerRanks: e.target.checked })
          }
        />
        <span className="flex flex-col gap-0.5">
          <span className="font-medium">I’m ranking too</span>
          <span className="text-xs text-muted-foreground">
            Turn off to just run the list: your own ranking isn’t counted or
            shown as a participant.
          </span>
        </span>
      </label>

      <Sub
        title="Narrow down new items first"
        hint="Swipe keep or skip on new items before ranking them. Auto offers it for lists of more than 20 items."
      >
        <Segmented<NarrowDown>
          label="Narrow down"
          value={s.narrowDown}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'on', label: 'On' },
            { value: 'off', label: 'Off' },
          ]}
          onChange={(mode) => setNarrowDown(list.id, mode)}
        />
      </Sub>
    </>
  );
}
