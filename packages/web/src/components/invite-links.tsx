import { Check, ChevronDown, Link2, Pencil, Share, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { LIMITS, type InviteLink, type People } from 'shared';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Sheet } from '@/components/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import { copyText } from '@/lib/copy';
import type { List } from '@/lib/lists';
import {
  deleteLink,
  joinUrl,
  removeLinkMembers,
  renameLink,
  useCreateLink,
} from '@/lib/people';
import { showError, showNote } from '@/lib/toast';

const persons = (n: number) => (n === 1 ? '1 person' : `${n} people`);

const canShare = typeof navigator !== 'undefined' && 'share' in navigator;

const isGone = (l: InviteLink) =>
  !!l.expiresAt && new Date(l.expiresAt).getTime() <= Date.now();

/** "Dec 28", with the year only when it isn't this one. */
function shortDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === new Date().getFullYear()
      ? {}
      : { year: 'numeric' }),
  });
}

/** The name (or when it was made), who joined, and why it doesn't work if it doesn't. */
function meta(l: InviteLink): string {
  const parts = [
    l.label ?? `Made ${shortDate(l.createdAt)}`,
    l.joinCount > 0 ? `${l.joinCount} joined` : 'nobody joined yet',
  ];
  if (!l.enabled) parts.push('turned off');
  else if (isGone(l)) parts.push('expired');
  return parts.join(' · ');
}

/** The links that work come first; the first of them is the one shown. */
function ordered(links: InviteLink[]): InviteLink[] {
  const works = (l: InviteLink) => l.enabled && !isGone(l);
  return [...links.filter(works), ...links.filter((l) => !works(l))];
}

/**
 * The invite links: the current one to tap and copy, older ones behind an
 * expander, and one way to make another.
 */
export function InviteLinks({ list, people }: { list: List; people: People }) {
  const [more, setMore] = useState(false);
  const [making, setMaking] = useState(false);
  const [first, ...rest] = ordered(people.links);

  return (
    <div className="flex flex-col gap-2">
      <div>
        <h4 className="text-sm font-medium">Invite links</h4>
        <p className="text-sm text-muted-foreground">
          Anyone with a link can join and rank.
        </p>
      </div>
      {first && <LinkRow listId={list.id} listName={list.name} link={first} />}
      {rest.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={more}
            className="flex min-h-9 cursor-pointer items-center gap-1 self-start text-sm text-muted-foreground underline-offset-4 hover:underline"
            onClick={() => setMore((m) => !m)}
          >
            {more
              ? 'Hide other links'
              : `${rest.length} more link${rest.length === 1 ? '' : 's'}`}
            <ChevronDown
              className={`size-4 transition-transform ${more ? 'rotate-180' : ''}`}
            />
          </button>
          {more &&
            rest.map((l) => (
              <LinkRow
                key={l.id}
                listId={list.id}
                listName={list.name}
                link={l}
              />
            ))}
        </>
      )}
      <div className="mt-1 flex justify-end">
        <Button
          variant="outline"
          className="h-11 max-sm:w-full"
          onClick={() => setMaking(true)}
        >
          <Link2 /> New link
        </Button>
      </div>
      {making && (
        <NewLinkSheet listId={list.id} onClose={() => setMaking(false)} />
      )}
    </div>
  );
}

/** A name (optional, only the owner sees it) and a button: the link is made and copied. */
function NewLinkSheet({
  listId,
  onClose,
}: {
  listId: string;
  onClose: () => void;
}) {
  const create = useCreateLink(listId);
  const [label, setLabel] = useState('');

  async function make() {
    try {
      const link = await create.mutateAsync({
        label: label.trim() || undefined,
      });
      onClose();
      if (await copyText(joinUrl(link.token))) showNote('Link copied');
    } catch (e) {
      showError(`Couldn’t make the link: ${messageOf(e)}`);
    }
  }

  return (
    <Sheet title="New link" onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void make();
        }}
      >
        <NameField value={label} onChange={setLabel} />
        <div className="flex justify-end">
          <Button type="submit" size="lg" disabled={create.isPending}>
            Make link
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function NameField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-muted-foreground">
        Name (optional, only you see it)
      </span>
      <Input
        className="h-12 text-base"
        placeholder="Family chat"
        value={value}
        maxLength={LIMITS.linkLabel}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/** Adds, changes or (left empty) clears a link's name. */
function LinkNameSheet({
  listId,
  link,
  onClose,
}: {
  listId: string;
  link: InviteLink;
  onClose: () => void;
}) {
  const [label, setLabel] = useState(link.label ?? '');
  const [busy, setBusy] = useState(false);

  async function save() {
    const next = label.trim();
    if (next === (link.label ?? '')) return onClose();
    setBusy(true);
    try {
      await renameLink(listId, link.id, next);
      onClose();
    } catch (e) {
      showError(`Couldn’t save the name: ${messageOf(e)}`);
      setBusy(false);
    }
  }

  return (
    <Sheet title="Link name" onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <NameField value={label} onChange={setLabel} />
        <div className="flex justify-end">
          <Button type="submit" size="lg" disabled={busy}>
            Save
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/** One link: its address to tap and copy, Share on phones, and the trash. */
function LinkRow({
  listId,
  listName,
  link,
}: {
  listId: string;
  listName: string;
  link: InviteLink;
}) {
  const [copied, setCopied] = useState(false);
  const [naming, setNaming] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [alsoPeople, setAlsoPeople] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = joinUrl(link.token);
  const dead = !link.enabled || isGone(link);

  async function copy() {
    if (!(await copyText(url)))
      return showError('Couldn’t copy. Select the link and copy it.');
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function share() {
    try {
      await navigator.share({ title: listName, url });
    } catch {
      // Closing the share sheet is not an error.
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      if (alsoPeople && link.joinCount > 0) {
        const n = await removeLinkMembers(listId, link.id);
        showNote(`Removed ${persons(n)}`);
      }
      await deleteLink(listId, link.id);
      setConfirm(false);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label={copied ? 'Copied' : `Copy link ${url}`}
          className={`flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md border bg-muted px-3 text-left text-sm hover:bg-accent ${dead ? 'opacity-70' : ''}`}
          onClick={() => void copy()}
        >
          <span className="min-w-0 flex-1 truncate">
            {copied ? 'Copied' : url.replace(/^https?:\/\//, '')}
          </span>
          {copied && <Check className="size-4 shrink-0" />}
        </button>
        {canShare && !dead && (
          <Button
            variant="ghost"
            size="icon"
            className="size-11 shrink-0"
            aria-label="Share link"
            onClick={() => void share()}
          >
            <Share />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="size-11 shrink-0"
          aria-label="Delete link"
          onClick={() => {
            setError(null);
            setAlsoPeople(false);
            setConfirm(true);
          }}
        >
          <Trash2 />
        </Button>
      </div>
      <button
        type="button"
        aria-haspopup="dialog"
        className="flex min-h-9 max-w-full cursor-pointer items-center gap-1.5 self-start px-1 text-left text-xs text-muted-foreground underline-offset-4 hover:underline"
        onClick={() => setNaming(true)}
      >
        <span className="min-w-0 break-words">{meta(link)}</span>
        <Pencil aria-hidden className="size-3 shrink-0" />
        <span className="sr-only">Edit name</span>
      </button>
      {naming && (
        <LinkNameSheet
          listId={listId}
          link={link}
          onClose={() => setNaming(false)}
        />
      )}
      <ConfirmDialog
        open={confirm}
        title="Delete this link?"
        confirmLabel="Delete link"
        busy={busy}
        error={error}
        onConfirm={() => void remove()}
        onClose={() => setConfirm(false)}
      >
        <p>
          It stops working at once.
          {link.joinCount > 0
            ? ` The ${persons(link.joinCount)} who joined through it stay.`
            : ''}
        </p>
        {link.joinCount > 0 && (
          <label className="flex min-h-11 cursor-pointer items-start gap-2">
            <input
              type="checkbox"
              className="mt-1 size-4"
              checked={alsoPeople}
              onChange={(e) => setAlsoPeople(e.target.checked)}
            />
            <span>
              Also remove the {persons(link.joinCount)} who joined through it.
              Their rankings of this list are deleted and can’t be undone.
            </span>
          </label>
        )}
      </ConfirmDialog>
    </div>
  );
}
