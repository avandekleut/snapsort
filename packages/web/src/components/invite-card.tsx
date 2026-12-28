import { Check, ChevronDown, Copy, Mail, Share, Users } from 'lucide-react';
import { useState } from 'react';
import { LIMITS, type EmailInviteResult, type People } from 'shared';
import { InviteFromListsSheet } from '@/components/invite-from-lists-sheet';
import { LinkManager } from '@/components/link-manager';
import { Sheet } from '@/components/sheet';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import { copyText } from '@/lib/copy';
import type { List } from '@/lib/lists';
import { useMe } from '@/lib/me';
import { meKey, queryClient } from '@/lib/query';
import {
  joinUrl,
  sendEmailInvites,
  setAccountName,
  useCreateLink,
  useInviteCandidates,
  useTypedAddresses,
} from '@/lib/people';
import { showError, showNote } from '@/lib/toast';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const canShare = typeof navigator !== 'undefined' && 'share' in navigator;

/** The invite link most people need: the first one that still works. */
function usableLink(people: People) {
  return people.links.find(
    (l) =>
      l.enabled &&
      (!l.expiresAt || new Date(l.expiresAt).getTime() > Date.now()),
  );
}

/**
 * The one place to invite from: copy (or share) the link, add people by
 * email, and, folded away, manage the links themselves.
 */
export function InviteCard({ list, people }: { list: List; people: People }) {
  const create = useCreateLink(list.id);
  const [copied, setCopied] = useState(false);
  const [manage, setManage] = useState(false);
  const [email, setEmail] = useState(false);
  const [text, setText] = useState('');
  const [picker, setPicker] = useState(false);
  const candidates = useInviteCandidates(list.id, true);
  const link = usableLink(people);

  /** The link to hand out: the existing one, or a new one when there is none. */
  async function theUrl(): Promise<string | null> {
    if (link) return joinUrl(link.token);
    try {
      return joinUrl((await create.mutateAsync({})).token);
    } catch (e) {
      showError(`Couldn’t make the link: ${messageOf(e)}`);
      return null;
    }
  }

  async function copy() {
    const url = await theUrl();
    if (!url) return;
    if (!(await copyText(url)))
      return showError('Couldn’t copy. Open Manage links and copy it there.');
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function share() {
    const url = await theUrl();
    if (!url) return;
    try {
      await navigator.share({ title: list.name, url });
    } catch {
      // Closing the share sheet is not an error.
    }
  }

  return (
    <section
      aria-label="Invite people"
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <div>
        <h3 className="font-medium">Invite people</h3>
        <p className="text-sm text-muted-foreground">
          Anyone with the link can join and rank.
        </p>
      </div>
      <div className="flex gap-2">
        <Button
          variant="outline"
          className="h-11 flex-1"
          onClick={() => setEmail(true)}
        >
          <Mail /> Add by email
        </Button>
        {canShare && (
          <Button
            variant="outline"
            className="h-11 flex-1"
            disabled={create.isPending}
            onClick={() => void share()}
          >
            <Share /> Share
          </Button>
        )}
      </div>
      <Button
        size="lg"
        className="w-full"
        disabled={create.isPending}
        onClick={() => void copy()}
      >
        {copied ? <Check /> : <Copy />}
        {copied ? 'Copied' : link ? 'Copy link' : 'Make and copy a link'}
      </Button>
      <button
        type="button"
        aria-expanded={manage}
        className="flex min-h-9 cursor-pointer items-center gap-1 self-start text-sm text-muted-foreground underline-offset-4 hover:underline"
        onClick={() => setManage((m) => !m)}
      >
        Manage links
        <ChevronDown
          className={`size-4 transition-transform ${manage ? 'rotate-180' : ''}`}
        />
      </button>
      {manage && <LinkManager list={list} people={people} />}

      {email && (
        <EmailInviteSheet
          list={list}
          people={people}
          text={text}
          setText={setText}
          hasOtherLists={(candidates.data?.length ?? 0) > 0}
          onPicker={() => {
            setEmail(false);
            setPicker(true);
          }}
          onClose={() => setEmail(false)}
        />
      )}
      {picker && candidates.data && (
        <InviteFromListsSheet
          listId={list.id}
          candidates={candidates.data}
          leftToday={people.emailInvitesLeftToday}
          onClose={() => setPicker(false)}
        />
      )}
    </section>
  );
}

const WORD = {
  sent: 'sent',
  failed: 'failed to send',
  invalid: 'not an email address',
  limit: 'not sent: daily limit reached',
} as const;

/** Addresses to invite (with ones used before suggested), and the way into "from your other lists". */
function EmailInviteSheet({
  list,
  people,
  text,
  setText,
  hasOtherLists,
  onPicker,
  onClose,
}: {
  list: List;
  people: People;
  text: string;
  setText: (t: string) => void;
  hasOtherLists: boolean;
  onPicker: () => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<EmailInviteResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const me = useMe();
  const typed = useTypedAddresses(list.id, true);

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
      if (out.every((r) => r.status === 'sent')) {
        setText('');
        showNote(
          out.length === 1
            ? 'Invited 1 person'
            : `Invited ${out.length} people`,
        );
        onClose();
        return;
      }
      setResults(out);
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

  return (
    <Sheet title="Add by email" onClose={onClose}>
      <p className="-mt-2 text-sm text-muted-foreground">
        Each email holds one personal link. It never signs anyone in.
      </p>
      {hasOtherLists && (
        <Button variant="outline" className="h-11 w-full" onClick={onPicker}>
          <Users /> From your other lists
        </Button>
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
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground">Your name in the email</span>
        <AccountName initial={me.data?.name ?? ''} />
      </label>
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
              {r.address ?? r.name}: {WORD[r.status]}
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
    </Sheet>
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
