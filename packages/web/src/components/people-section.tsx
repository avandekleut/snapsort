import { FlaskConical } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { type JoinMode, type NarrowDown } from 'shared';
import { InviteCard } from '@/components/invite-card';
import { PeopleList } from '@/components/people-list';
import { SignInForm } from '@/components/sign-in-form';
import { Segmented } from '@/components/segmented';
import { Button } from '@/components/ui/button';
import { messageOf } from '@/lib/api';
import { setNarrowDown, updateSettings, type List } from '@/lib/lists';
import { listKey, meKey, queryClient } from '@/lib/query';
import { addTestPeople, usePeople } from '@/lib/people';
import { showError } from '@/lib/toast';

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
          {people.data.ownerHasEmail ? (
            <InviteCard list={list} people={people.data} />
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
          <PeopleList list={list} people={people.data} />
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
