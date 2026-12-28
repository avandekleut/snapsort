import {
  Mail,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  UserMinus,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { LIMITS, type EmailInvite, type People, type Person } from 'shared';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ActionSheet, type SheetAction } from '@/components/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import type { List } from '@/lib/lists';
import {
  cancelInvite,
  removeMember,
  renameMember,
  resendInvite,
} from '@/lib/people';
import { showError, showNote } from '@/lib/toast';

const persons = (n: number) => (n === 1 ? '1 person' : `${n} people`);

function progressText(p: Person['progress']): string {
  const parts = [
    !p.started ? 'Not started' : p.done ? 'Done' : `${p.percent}%`,
  ];
  if (p.newItems > 0)
    parts.push(
      `${p.newItems} new ${p.newItems === 1 ? 'item' : 'items'} to place`,
    );
  return parts.join(' · ');
}

/** "Joined", plus the link's label when the owner gave it one, then how far they are. */
function joinedText(p: Person): string {
  const v = p.joinedVia;
  const where =
    v.type === 'link' && v.label ? `Joined via ${v.label}` : 'Joined';
  return `${where} · ${progressText(p.progress)}`;
}

/** A person's first letter in a quiet circle; a dashed one with a mail icon for an invite. */
function Avatar({ name, pending }: { name: string; pending?: boolean }) {
  return (
    <span
      aria-hidden
      className={
        pending
          ? 'flex size-9 shrink-0 items-center justify-center rounded-full border border-dashed text-muted-foreground'
          : 'flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium text-muted-foreground'
      }
    >
      {pending ? (
        <Mail className="size-4" />
      ) : (
        name.trim().charAt(0).toUpperCase()
      )}
    </span>
  );
}

function Row({
  avatar,
  title,
  sub,
  menu,
  children,
}: {
  avatar: ReactNode;
  title: string;
  sub: string;
  menu?: { label: string; onOpen: () => void };
  children?: ReactNode;
}) {
  return (
    <li className="flex min-h-16 items-center gap-3 py-1.5 pr-1 pl-3">
      {avatar}
      {children ?? (
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{title}</div>
          <div className="text-xs text-muted-foreground">{sub}</div>
        </div>
      )}
      {menu && (
        <Button
          variant="ghost"
          size="icon"
          className="size-11 shrink-0 text-muted-foreground"
          aria-label={menu.label}
          aria-haspopup="dialog"
          onClick={menu.onOpen}
        >
          <MoreHorizontal />
        </Button>
      )}
    </li>
  );
}

type Open =
  { kind: 'person'; person: Person } | { kind: 'invite'; invite: EmailInvite };

/** Everyone in one list: you, the people who joined, and email invites not yet joined. */
export function PeopleList({ list, people }: { list: List; people: People }) {
  const [menu, setMenu] = useState<Open | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Person | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = people.emailInvites.filter((i) => !i.joinedAt);
  const total = people.members.length + 1;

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

  function actions(o: Open): SheetAction[] {
    if (o.kind === 'person')
      return [
        {
          label: 'Rename',
          icon: <Pencil />,
          onPick: () => setRenaming(o.person.userId),
        },
        {
          label: 'Remove',
          icon: <UserMinus />,
          destructive: true,
          onPick: () => {
            setError(null);
            setRemoving(o.person);
          },
        },
      ];
    return [
      {
        label: 'Resend invite',
        icon: <RefreshCw />,
        onPick: () =>
          void resendInvite(list.id, o.invite.id)
            .then(() => showNote('Invite sent again'))
            .catch((e: unknown) =>
              showError(`Couldn’t resend: ${messageOf(e)}`),
            ),
      },
      {
        label: 'Cancel invite',
        icon: <X />,
        destructive: true,
        onPick: () =>
          void cancelInvite(list.id, o.invite.id)
            .then(() => showNote('Invite cancelled'))
            .catch((e: unknown) =>
              showError(`Couldn’t cancel: ${messageOf(e)}`),
            ),
      },
    ];
  }

  const ownerSub =
    people.owner.ranking && people.owner.progress
      ? progressText(people.owner.progress)
      : 'Not ranking';

  return (
    <section aria-label="Everyone" className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">
        {total === 1 ? 'Just you' : `${persons(total)}, including you`}
        {pending.length > 0 && (
          <span className="font-normal text-muted-foreground">
            {' '}
            · {pending.length} invited
          </span>
        )}
      </h3>
      <ul className="flex flex-col divide-y rounded-xl border bg-card">
        <Row
          avatar={<Avatar name={people.owner.name ?? 'You'} />}
          title="You"
          sub={ownerSub}
        />
        {people.members.map((m) =>
          renaming === m.userId ? (
            <RenameRow
              key={m.userId}
              listId={list.id}
              person={m}
              onDone={() => setRenaming(null)}
            />
          ) : (
            <Row
              key={m.userId}
              avatar={<Avatar name={m.name} />}
              title={m.name}
              sub={joinedText(m)}
              menu={{
                label: `More for ${m.name}`,
                onOpen: () => setMenu({ kind: 'person', person: m }),
              }}
            />
          ),
        )}
        {pending.map((i) => {
          const who = i.name ?? i.address ?? 'Invited person';
          return (
            <Row
              key={i.id}
              avatar={<Avatar name={who} pending />}
              title={who}
              sub="Invited by email · not joined yet"
              menu={{
                label: `More for ${who}`,
                onOpen: () => setMenu({ kind: 'invite', invite: i }),
              }}
            />
          );
        })}
      </ul>
      {people.members.length === 0 && pending.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Nobody else yet.
          {people.ownerHasEmail && ' Share the link above.'}
        </p>
      )}
      {menu && (
        <ActionSheet
          title={
            menu.kind === 'person'
              ? menu.person.name
              : (menu.invite.name ?? menu.invite.address ?? 'Invite')
          }
          actions={actions(menu)}
          onClose={() => setMenu(null)}
        />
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
    </section>
  );
}

/** The row, turned into a name box until saved or cancelled. */
function RenameRow({
  listId,
  person,
  onDone,
}: {
  listId: string;
  person: Person;
  onDone: () => void;
}) {
  const [name, setName] = useState(person.name);
  const [busy, setBusy] = useState(false);

  async function save() {
    const next = name.trim();
    if (!next || next === person.name) return onDone();
    setBusy(true);
    try {
      await renameMember(listId, person.userId, next);
      onDone();
    } catch (e) {
      showError(`Couldn’t rename: ${messageOf(e)}`);
      setBusy(false);
    }
  }

  return (
    <li className="py-2 pr-2 pl-3">
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Input
          autoFocus
          aria-label={`New name for ${person.name}`}
          className="h-11 text-base"
          value={name}
          maxLength={LIMITS.memberName}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onDone()}
        />
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            className="h-11"
            onClick={onDone}
          >
            Cancel
          </Button>
          <Button type="submit" className="h-11" disabled={busy}>
            Save
          </Button>
        </div>
      </form>
    </li>
  );
}
