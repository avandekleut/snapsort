import { Link } from '@tanstack/react-router';
import {
  ChevronRight,
  Copy,
  EyeOff,
  Gift,
  Lock,
  Play,
  Share2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  countsInDraft,
  type DraftSettings,
  type InviteLink,
  type OwnerResults,
  type People,
  type PersonProgress,
} from 'shared';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { OwnerName } from '@/components/name-field';
import { copyText, Sub } from '@/components/people-section';
import { RunBreakdown } from '@/components/results-view';
import { Segmented } from '@/components/segmented';
import { Toggle } from '@/components/settings-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { messageOf } from '@/lib/api';
import { updateSettings, type List } from '@/lib/lists';
import { joinUrl, usePeople } from '@/lib/people';
import {
  handOutLeftovers,
  refreshMyResults,
  runDraft,
  useOwnerResults,
} from '@/lib/results';
import { showError, showNote, showToast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const plural = (n: number, word: string) =>
  `${n} ${n === 1 ? word : word === 'copy' ? 'copies' : `${word}s`}`;
const persons = (n: number) => (n === 1 ? '1 person' : `${n} people`);

/** An invite link someone can still join through. */
function usableLink(links: InviteLink[]): InviteLink | undefined {
  return links.find(
    (l) =>
      l.enabled &&
      (!l.expiresAt || new Date(l.expiresAt) > new Date()) &&
      (l.maxUses === null || l.joinCount < l.maxUses),
  );
}

interface Who extends PersonProgress {
  name: string;
  progress: PersonProgress;
}

/** Everyone whose ranking could count: the members, and the owner when they rank too. */
function whoCounts(people: People): Who[] {
  return [
    ...(people.owner.ranking && people.owner.progress
      ? [
          {
            name: 'You',
            ...people.owner.progress,
            progress: people.owner.progress,
          },
        ]
      : []),
    ...people.members.map((m) => ({
      name: m.name,
      ...m.progress,
      progress: m.progress,
    })),
  ];
}

/**
 * The Results tab (owner only): what everyone's rankings decide. Only Draft
 * (hand the items out) is built. See "The Results tab" in DESIGN.md.
 */
export function ResultsTab({ list }: { list: List }) {
  const people = usePeople(list.id);
  const results = useOwnerResults(list.id);
  const [dropped, setDropped] = useState<Dropped>([]);
  const [ranTick, setRanTick] = useState(0);
  const [flash, setFlash] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  // After a run, bring the new summary into view: the button that ran it is
  // far below the results.
  useEffect(() => {
    if (ranTick === 0) return;
    const frame = requestAnimationFrame(() => {
      const reduce = window.matchMedia(
        '(prefers-reduced-motion: reduce)',
      ).matches;
      summaryRef.current?.scrollIntoView({
        behavior: reduce ? 'auto' : 'smooth',
        block: 'start',
      });
      setFlash(true);
    });
    const off = setTimeout(() => setFlash(false), 1600);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(off);
    };
  }, [ranTick]);
  const ranNow = () => {
    showNote('Draft run');
    setRanTick((n) => n + 1);
  };

  if (people.isPending || results.isPending)
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (people.isError || results.isError)
    return (
      <div role="alert" className="flex flex-col items-start gap-2 text-sm">
        <p className="text-destructive">
          {messageOf(people.error ?? results.error)}
        </p>
        <Button
          variant="outline"
          onClick={() => {
            void people.refetch();
            void results.refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );

  const who = whoCounts(people.data);
  const ran = results.data.run !== null;
  const setup = (
    <>
      <ModePicker />
      {people.data.members.length === 0 && !ran ? (
        <Explainer listId={list.id} />
      ) : (
        <>
          <Readiness list={list} people={people.data} who={who} />
          {people.data.owner.ranking && people.data.owner.name && (
            <div className="rounded-lg border bg-card py-1 pr-1 pl-3">
              <OwnerName
                name={people.data.owner.name}
                hint="You rank too. This is the name everyone sees for you."
              />
            </div>
          )}
          <DraftSettingsCard
            list={list}
            who={who}
            ran={ran}
            onDropped={setDropped}
            onRan={ranNow}
          />
        </>
      )}
    </>
  );
  return (
    <section aria-label="Results" className="flex flex-col gap-6">
      {dropped.length > 0 && (
        <DroppedNotice dropped={dropped} onClose={() => setDropped([])} />
      )}
      {ran ? (
        <>
          <LatestRun
            list={list}
            results={results.data}
            onDropped={setDropped}
            onRan={ranNow}
            summaryRef={summaryRef}
            flash={flash}
          />
          <Disclosure
            title="Draft setup"
            hint="Who counts, the rules, and running again"
          >
            {setup}
          </Disclosure>
        </>
      ) : (
        setup
      )}
    </section>
  );
}

/** A section folded away until opened. */
function Disclosure({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
        className="flex min-h-14 w-full cursor-pointer items-center gap-2 rounded-lg border bg-card px-3 text-left hover:bg-accent"
      >
        <ChevronRight
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform',
            open && 'rotate-90',
          )}
        />
        <span className="flex min-w-0 flex-col">
          <span className="font-medium">{title}</span>
          <span className="truncate text-xs text-muted-foreground">{hint}</span>
        </span>
      </button>
      {open && <div className="flex flex-col gap-6">{children}</div>}
    </section>
  );
}

function ModePicker() {
  const modes = [
    { id: 'draft', label: 'Draft', hint: 'Hand the items out among people' },
    { id: 'one', label: 'Pick one', hint: 'One winner, like a restaurant' },
    { id: 'topn', label: 'Pick top N', hint: 'The best few of the list' },
  ];
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-sm font-medium" id="mode-heading">
        What should everyone’s rankings decide?
      </h2>
      <div
        role="radiogroup"
        aria-labelledby="mode-heading"
        className="flex flex-col gap-1.5"
      >
        {modes.map((m) => {
          const on = m.id === 'draft';
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-disabled={!on}
              disabled={!on}
              className={cn(
                'flex min-h-14 items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 text-left',
                on && 'border-primary bg-primary/5',
                !on && 'opacity-60',
              )}
            >
              <span className="flex flex-col">
                <span className="font-medium">{m.label}</span>
                <span className="text-xs text-muted-foreground">{m.hint}</span>
              </span>
              {!on && (
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  Coming soon
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Explainer({ listId }: { listId: string }) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-accent p-4">
      <p className="text-sm">
        Hand the items out among a group. Everyone ranks, then each person gets
        the items they want most.
      </p>
      <div className="flex justify-end">
        <Link to="/lists/$listId/people" params={{ listId }}>
          <Button size="lg">Invite people</Button>
        </Link>
      </div>
    </div>
  );
}

function Readiness({
  list,
  people,
  who,
}: {
  list: List;
  people: People;
  who: Who[];
}) {
  const [noLink, setNoLink] = useState(false);
  const done = who.filter((w) => w.done).length;
  const waiting = who.filter((w) => !w.done);
  const link = usableLink(people.links);

  async function remind() {
    if (!link) {
      setNoLink(true);
      return;
    }
    setNoLink(false);
    const message = `${
      waiting.length === 1
        ? '1 of you still needs'
        : `${waiting.length} of you still need`
    } to finish ranking ${list.name}: ${joinUrl(link.token)}`;
    if (await copyText(message)) showNote('Reminder copied');
    else showError('Couldn’t copy. Select and copy the link on People.');
  }

  return (
    <section
      aria-label="Who has finished"
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <span className="text-sm font-medium">
        {done} of {who.length} {who.length === 1 ? 'person' : 'people'} finished
        ranking
      </span>
      <Progress value={who.length ? done / who.length : 0} />
      {waiting.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {waiting
            .map(
              (w) => `${w.name} ${w.started ? `${w.percent}%` : 'not started'}`,
            )
            .join(', ')}
        </p>
      )}
      {waiting.length > 0 && (
        <div className="flex flex-col items-end gap-2">
          {noLink && (
            <p role="status" className="self-start text-sm">
              There’s no invite link to send yet. Make one on{' '}
              <Link
                to="/lists/$listId/people"
                params={{ listId: list.id }}
                className="underline underline-offset-4"
              >
                People
              </Link>
              .
            </p>
          )}
          <Button
            variant="outline"
            className="h-11"
            onClick={() => void remind()}
          >
            <Copy /> Copy reminder
          </Button>
        </div>
      )}
    </section>
  );
}

type Dropped = Awaited<ReturnType<typeof runDraft>>;

/** Locks a rerun couldn't keep, with the reason for each. */
function DroppedNotice({
  dropped,
  onClose,
}: {
  dropped: Dropped;
  onClose: () => void;
}) {
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-lg border bg-accent p-3 text-sm"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-medium">
          {dropped.length === 1
            ? '1 lock no longer fits and was dropped'
            : `${dropped.length} locks no longer fit and were dropped`}
        </p>
        <ul className="text-muted-foreground">
          {dropped.map((d, i) => (
            <li key={i}>
              {d.label} for {d.name}: {d.reason}
            </li>
          ))}
        </ul>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="-mt-1 -mr-1 size-11 shrink-0"
        aria-label="Close"
        onClick={onClose}
      >
        <X />
      </Button>
    </div>
  );
}

function DraftSettingsCard({
  list,
  who,
  ran,
  onDropped,
  onRan,
}: {
  list: List;
  who: Who[];
  ran: boolean;
  onDropped: (d: Dropped) => void;
  onRan: () => void;
}) {
  const d = list.settings.draft;
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const change = (patch: Partial<DraftSettings>) =>
    updateSettings(list.id, { draft: { ...d, ...patch } });
  const counted = who.filter((w) =>
    countsInDraft(w.progress, d.includeUnfinished),
  ).length;
  const copies = list.items.reduce((n, i) => n + (i.copies ?? 1), 0);

  async function run() {
    setConfirm(false);
    setBusy(true);
    try {
      onDropped(await runDraft(list.id));
      onRan();
    } catch (e) {
      showError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Draft settings" className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold tracking-tight">Draft settings</h2>
      <Sub title="Items per person">
        <Segmented<DraftSettings['items']>
          label="Items per person"
          value={d.items}
          options={[
            { value: 'one', label: 'One' },
            { value: 'upTo', label: 'Up to N' },
            { value: 'all', label: 'Unlimited' },
          ]}
          onChange={(items) => change({ items })}
        />
        {d.items === 'upTo' && (
          <label className="flex items-center gap-3 text-sm">
            Up to
            <Input
              type="number"
              inputMode="numeric"
              min={2}
              max={100}
              aria-label="Most items each person can get"
              className="h-11 w-20 text-base"
              value={d.max}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                if (n >= 2 && n <= 100) change({ max: n });
              }}
            />
            items each
          </label>
        )}
      </Sub>
      <Sub
        title="Items someone threw out"
        hint={
          d.unwanted === 'never'
            ? 'Never given, even if that leaves some unclaimed.'
            : 'Given only when nothing they wanted is left.'
        }
      >
        <Segmented<DraftSettings['unwanted']>
          label="Items someone threw out"
          value={d.unwanted}
          options={[
            { value: 'never', label: 'Never given' },
            { value: 'lastResort', label: 'Last resort' },
          ]}
          onChange={(unwanted) => change({ unwanted })}
        />
      </Sub>
      <Toggle
        label="Same item twice"
        hint="Let one person get two copies of the same item."
        checked={d.sameItemTwice}
        onChange={(sameItemTwice) => change({ sameItemTwice })}
      />
      <Toggle
        label="Include people who haven’t finished"
        hint="Count rankings that aren’t finished. Items they haven’t placed count as unwanted. Anyone who hasn’t placed anything is always left out."
        checked={d.includeUnfinished}
        onChange={(includeUnfinished) => change({ includeUnfinished })}
      />
      <div className="flex flex-col items-end gap-2">
        <p className="self-start text-sm text-muted-foreground">
          {plural(list.items.length, 'item')} · {plural(copies, 'copy')} ·{' '}
          {persons(counted)}
          {counted === 0 ? ' · nobody has finished yet' : ''}
        </p>
        <Button
          size="lg"
          disabled={busy || counted === 0}
          onClick={() =>
            ran && list.settings.resultsShared ? setConfirm(true) : void run()
          }
        >
          <Play /> {ran ? 'Run again' : 'Run draft'}
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        title="Run the draft again?"
        confirmLabel="Run again"
        neutral
        onConfirm={() => void run()}
        onClose={() => setConfirm(false)}
      >
        <p>Results are shared, so everyone will see the new ones.</p>
        <p className="text-muted-foreground">
          They can change for everyone, not only for people who changed their
          ranking.
        </p>
      </ConfirmDialog>
    </section>
  );
}

function LatestRun({
  list,
  results,
  onDropped,
  onRan,
  summaryRef,
  flash,
}: {
  list: List;
  results: OwnerResults;
  onDropped: (d: Dropped) => void;
  onRan: () => void;
  summaryRef: React.RefObject<HTMLDivElement | null>;
  flash: boolean;
}) {
  const run = results.run!;
  const c = run.counts;
  const [busy, setBusy] = useState(false);
  const when = new Date(run.ranAt).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  // Copies, when some item has more than one.
  const many = results.items.some((i) => i.copies > 1);
  const limit =
    run.settings.items === 'one'
      ? 1
      : run.settings.items === 'upTo'
        ? run.settings.max
        : null;
  const perPerson = new Map<string, number>();
  for (const a of results.assignments)
    perPerson.set(a.userId, (perPerson.get(a.userId) ?? 0) + 1);
  const atLimit =
    limit !== null &&
    run.people.length > 0 &&
    run.people.every((p) => (perPerson.get(p.userId) ?? 0) >= limit);
  const got = new Set(results.assignments.map((a) => a.userId)).size;

  const [confirm, setConfirm] = useState(false);

  async function again() {
    setConfirm(false);
    setBusy(true);
    try {
      onDropped(await runDraft(list.id));
      onRan();
    } catch (e) {
      showError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function handOut() {
    setBusy(true);
    try {
      await handOutLeftovers(list.id);
    } catch (e) {
      showError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Draft results" className="flex flex-col gap-4">
      <div
        ref={summaryRef}
        className={cn(
          'flex scroll-mt-16 flex-col gap-3 rounded-lg border bg-card p-4 transition-shadow duration-700',
          flash && 'ring-2 ring-primary/60',
        )}
      >
        <div className="flex flex-col gap-0.5">
          <h2 className="text-lg font-semibold tracking-tight">
            {plural(c.assigned, many ? 'copy' : 'item')} to {persons(got)}
          </h2>
          <p className="text-sm text-muted-foreground">Run {when}</p>
        </div>
        <ul aria-label="How choices went" className="flex flex-wrap gap-1.5">
          <Stat label="1st" n={c.first} tone="good" />
          {c.second > 0 && <Stat label="2nd" n={c.second} />}
          {c.later > 0 && <Stat label="3rd+" n={c.later} />}
          {c.unwanted > 0 && (
            <Stat label="Unwanted" n={c.unwanted} tone="bad" />
          )}
          {run.locks.length > 0 && (
            <Stat
              label="Locked"
              n={run.locks.length}
              icon={<Lock aria-hidden className="size-3" />}
            />
          )}
        </ul>
        {c.leftover > 0 && (
          <div className="flex flex-col items-end gap-2">
            <p className="self-start text-sm">
              <span className="font-medium">
                {plural(c.leftover, many ? 'copy' : 'item')} left over
              </span>
              {run.canHandOut && (
                <span className="text-muted-foreground">
                  {' '}
                  · last resort, within each person’s limit
                </span>
              )}
              {!run.canHandOut && atLimit && (
                <span className="block text-muted-foreground">
                  Everyone has their {limit}. Change Items per person to hand
                  more out.
                </span>
              )}
            </p>
            {run.canHandOut && (
              <Button
                variant="outline"
                className="h-11"
                disabled={busy}
                onClick={() => void handOut()}
              >
                <Gift /> Hand them out
              </Button>
            )}
          </div>
        )}
        {run.leftOut.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Not counted:{' '}
            {run.leftOut
              .map(
                (p) =>
                  `${p.name} (${p.gone ? p.gone : p.reason === 'notFinished' ? 'not finished' : 'nothing placed'})`,
              )
              .join(', ')}
          </p>
        )}
        {results.changedSince > 0 && (
          <div className="flex flex-col gap-2 rounded-md bg-accent p-3">
            <p className="text-sm">
              {results.changedSince === 1
                ? '1 person has'
                : `${results.changedSince} people have`}{' '}
              changed their ranking since this run.
            </p>
            <div className="flex justify-end">
              <Button
                variant="outline"
                className="h-11"
                disabled={busy}
                onClick={() =>
                  list.settings.resultsShared ? setConfirm(true) : void again()
                }
              >
                Run again with latest rankings
              </Button>
            </div>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        title="Run the draft again?"
        confirmLabel="Run again"
        neutral
        onConfirm={() => void again()}
        onClose={() => setConfirm(false)}
      >
        <p>Results are shared, so everyone will see the new ones.</p>
        <p className="text-muted-foreground">
          They can change for everyone, not only for people who changed their
          ranking.
        </p>
      </ConfirmDialog>
      <ShareCard list={list} />
      <RunBreakdown listId={list.id} ownerId={list.ownerId} results={results} />
    </section>
  );
}

/** One count in the summary: "1st ×2". */
function Stat({
  label,
  n,
  tone,
  icon,
}: {
  label: string;
  n: number;
  tone?: 'good' | 'bad';
  icon?: React.ReactNode;
}) {
  return (
    <li
      className={cn(
        'flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium tabular-nums',
        tone === 'good' && 'bg-primary/15 text-primary',
        tone === 'bad' && 'bg-destructive/10 text-destructive',
        !tone && 'bg-muted text-muted-foreground',
      )}
    >
      {icon}
      {label} ×{n}
    </li>
  );
}

function ShareCard({ list }: { list: List }) {
  const s = list.settings;

  function set(change: { resultsShared?: boolean; showEveryone?: boolean }) {
    updateSettings(list.id, change);
    void refreshMyResults(list.id);
  }

  function toggleShared() {
    const next = !s.resultsShared;
    set({ resultsShared: next });
    showToast({
      message: next ? 'Results shared' : 'Results hidden',
      undo: () => set({ resultsShared: !next }),
    });
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <h3 className="font-medium">Share results</h3>
      <p className="text-sm text-muted-foreground">
        {s.resultsShared
          ? 'Everyone in the list can see their results.'
          : 'Only you can see these results.'}
      </p>
      <Toggle
        label="Show everyone’s results"
        hint="Off: each person sees only what they got."
        checked={s.showEveryone}
        onChange={(showEveryone) => set({ showEveryone })}
      />
      <div className="flex justify-end">
        <Button
          size="lg"
          variant={s.resultsShared ? 'outline' : 'default'}
          onClick={toggleShared}
        >
          {s.resultsShared ? <EyeOff /> : <Share2 />}
          {s.resultsShared ? 'Hide results' : 'Share results'}
        </Button>
      </div>
    </div>
  );
}
