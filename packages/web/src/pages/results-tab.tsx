import { Link } from '@tanstack/react-router';
import {
  ChevronRight,
  Copy,
  EyeOff,
  Gift,
  Mail,
  Lock,
  Play,
  Share2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  countsInDraft,
  countsInVoting,
  type DraftLock,
  type DraftSettings,
  type DraftStep,
  type ResultsMode,
  type OwnerResults,
  type People,
  type PersonProgress,
} from 'shared';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { OwnerName } from '@/components/name-field';
import { Sub } from '@/components/people-section';
import { copyText } from '@/lib/copy';
import { RunBreakdown } from '@/components/results-view';
import { VotingResults } from '@/components/voting-results';
import { Segmented } from '@/components/segmented';
import { Toggle } from '@/components/settings-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { failure, messageOf, api } from '@/lib/api';
import { emailReminders, emailResults } from '@/lib/mailing';
import { updateSettings, type List } from '@/lib/lists';
import { joinUrl, useInviteLink, usePeople } from '@/lib/people';
import {
  afterModeSaved,
  handOutLeftovers,
  handOutMore,
  refreshMyResults,
  removeStep,
  runDraft,
  useOwnerResults,
} from '@/lib/results';
import { showError, showNote, showToast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const plural = (n: number, word: string) =>
  `${n} ${n === 1 ? word : word === 'copy' ? 'copies' : `${word}s`}`;
const persons = (n: number) => (n === 1 ? '1 person' : `${n} people`);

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
 * The Results tab (owner only): what everyone's rankings decide: Draft (hand
 * the items out), Pick one or Pick top N. See "The Results tab" in DESIGN.md.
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
  const mode = list.settings.mode;
  const ranNow = () => {
    showNote(mode === 'draft' ? 'Draft run' : 'Results ready');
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
  const ran = results.data.kind !== null;
  const setup = (
    <>
      <ModePicker list={list} ran={ran} kind={results.data.kind} />
      {people.data.members.length === 0 && !ran ? (
        <Explainer listId={list.id} mode={mode} />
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
          {mode === 'draft' ? (
            <DraftSettingsCard
              list={list}
              who={who}
              ran={ran}
              steps={results.data.run?.steps ?? []}
              locks={results.data.run?.locks ?? []}
              onDropped={setDropped}
              onRan={ranNow}
            />
          ) : (
            <VotingSettingsCard
              list={list}
              who={who}
              ran={ran}
              onRan={ranNow}
            />
          )}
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
          {results.data.voting ? (
            <VotingResults
              list={list}
              results={results.data}
              onRan={ranNow}
              summaryRef={summaryRef}
              flash={flash}
              shareCard={<ShareCard list={list} voting />}
            />
          ) : (
            <LatestRun
              list={list}
              results={results.data}
              onDropped={setDropped}
              onRan={ranNow}
              summaryRef={summaryRef}
              flash={flash}
            />
          )}
          <Disclosure
            title={
              mode === 'draft'
                ? 'Draft setup'
                : mode === 'pickOne'
                  ? 'Pick one setup'
                  : 'Pick top N setup'
            }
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

function ModePicker({
  list,
  ran,
  kind,
}: {
  list: List;
  ran: boolean;
  kind: 'draft' | 'voting' | null;
}) {
  const modes: { id: ResultsMode; label: string; hint: string }[] = [
    { id: 'draft', label: 'Draft', hint: 'Hand the items out among people' },
    { id: 'pickOne', label: 'Pick one', hint: 'The group’s favourite' },
    { id: 'topN', label: 'Pick top N', hint: 'The group’s shortlist' },
  ];
  const [asking, setAsking] = useState<ResultsMode | null>(null);
  const current = list.settings.mode;
  const label = (id: ResultsMode) => modes.find((m) => m.id === id)!.label;
  // Draft and the voting modes don't share results: switching replaces them.
  const replaces = (mode: ResultsMode) =>
    ran && (kind === 'draft') !== (mode === 'draft');

  function choose(mode: ResultsMode) {
    if (mode === current) return;
    if (replaces(mode)) {
      setAsking(mode);
      return;
    }
    apply(mode);
  }
  function apply(mode: ResultsMode) {
    setAsking(null);
    // The server stops sharing when it deletes a run; show that at once.
    updateSettings(list.id, {
      mode,
      ...(replaces(mode) && { resultsShared: false }),
    });
    afterModeSaved(list.id);
  }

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
          const on = m.id === current;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => choose(m.id)}
              className={cn(
                'flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 text-left hover:bg-accent',
                on && 'border-primary bg-primary/5',
              )}
            >
              <span className="flex flex-col">
                <span className="font-medium">{m.label}</span>
                <span className="text-xs text-muted-foreground">{m.hint}</span>
              </span>
            </button>
          );
        })}
      </div>
      <ConfirmDialog
        open={asking !== null}
        title={
          asking === 'draft'
            ? 'Switch to Draft?'
            : `Switch to ${asking === 'pickOne' ? 'Pick one' : 'Pick top N'}?`
        }
        confirmLabel="Switch"
        onConfirm={() => asking && apply(asking)}
        onClose={() => setAsking(null)}
      >
        {asking !== null && list.settings.resultsShared ? (
          <p>
            {label(current)} results will be deleted and hidden from everyone.
            Share again after you run {label(asking)}.
          </p>
        ) : (
          <>
            <p>
              {asking === 'draft'
                ? 'This replaces the group ranking with a draft.'
                : 'This replaces the draft results.'}
            </p>
            <p className="text-muted-foreground">
              You’ll run it again afterwards. Rankings aren’t touched.
            </p>
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}

function Explainer({ listId, mode }: { listId: string; mode: ResultsMode }) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-accent p-4">
      <p className="text-sm">
        {mode === 'draft'
          ? 'Hand the items out among a group. Everyone ranks, then each person gets the items they want most.'
          : mode === 'pickOne'
            ? 'Pick one winner for the group. Everyone ranks, then the group’s favourite wins.'
            : 'Pick the group’s best few. Everyone ranks, then the top of the group’s ranking is the shortlist.'}
      </p>
      <div className="flex justify-end">
        <Link
          to="/lists/$listId/people"
          params={{ listId }}
          className="w-full sm:w-auto"
        >
          <Button size="lg" className="w-full">
            Invite people
          </Button>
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
  const [emailing, setEmailing] = useState(false);
  const done = who.filter((w) => w.done).length;
  const waiting = who.filter((w) => !w.done);
  const { token } = useInviteLink(list.id, people);

  async function remind() {
    if (!token) {
      showError('Couldn’t get the invite link. Try again from People.');
      return;
    }
    const message = `${
      waiting.length === 1
        ? '1 of you still needs'
        : `${waiting.length} of you still need`
    } to finish ranking ${list.name}: ${joinUrl(token)}`;
    if (await copyText(message)) showNote('Reminder copied');
    else showError('Couldn’t copy. Select and copy the link on People.');
  }

  async function emailReminder() {
    setEmailing(true);
    try {
      await emailReminders(list.id);
    } catch (error) {
      showError(messageOf(error));
    } finally {
      setEmailing(false);
    }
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
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              className="h-11"
              onClick={() => void remind()}
            >
              <Copy /> Copy reminder
            </Button>
            <Button
              className="h-11"
              disabled={emailing}
              onClick={() => void emailReminder()}
            >
              <Mail /> Email reminder
            </Button>
          </div>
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
  steps,
  locks,
  onDropped,
  onRan,
}: {
  list: List;
  who: Who[];
  ran: boolean;
  steps: DraftStep[];
  locks: DraftLock[];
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
        title="Items someone isn’t interested in"
        hint={
          d.unwanted === 'never'
            ? 'Never given, even if that leaves some unclaimed.'
            : 'Given only when nothing they wanted is left.'
        }
      >
        <Segmented<DraftSettings['unwanted']>
          label="Items someone isn’t interested in"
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
        hint="Count rankings that aren’t finished. Items they haven’t placed count as not interested. Anyone who hasn’t placed anything is always left out."
        checked={d.includeUnfinished}
        onChange={(includeUnfinished) => change({ includeUnfinished })}
      />
      {ran && steps.length > 0 && (
        <LastHandOut list={list} steps={steps} locks={locks} />
      )}
      <div className="flex flex-col items-end gap-2">
        <p className="self-start text-sm text-muted-foreground">
          {plural(list.items.length, 'item')} · {plural(copies, 'copy')} ·{' '}
          {persons(counted)}
          {counted === 0 ? ' · nobody has finished yet' : ''}
        </p>
        <Button
          size="lg"
          className="w-full sm:w-auto"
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

/** "Round 2 added: 1 more each": what one hand-out did, for the summary and the setup. */
function stepNote(step: DraftStep, index: number): string {
  const round = `Round ${index + 2} added`;
  if (step.kind === 'lastResort')
    return `${round}: last resort, ${plural(step.gave, 'item')} given`;
  const from = step.from?.items === 'one' ? 1 : (step.from?.max ?? 1);
  if (step.to?.items === 'all') return `${round}: until gone`;
  const more = (step.to?.max ?? from) - from;
  return `${round}: ${more} more each`;
}

/** The newest hand-out, with the way to take it back (newest first, one at a time). */
function LastHandOut({
  list,
  steps,
  locks,
}: {
  list: List;
  steps: DraftStep[];
  locks: DraftLock[];
}) {
  const last = steps[steps.length - 1]!;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const mine = locks.filter((l) => l.step === last.id).length;

  async function remove() {
    setBusy(true);
    try {
      await removeStep(list.id, last.id);
      setConfirm(false);
      showNote('Hand-out removed');
    } catch (e) {
      showError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sub title="Hand-outs" hint={stepNote(last, steps.length - 1)}>
      <div className="flex justify-end">
        <Button
          variant="outline"
          className="h-11"
          disabled={busy}
          onClick={() =>
            list.settings.resultsShared ? setConfirm(true) : void remove()
          }
        >
          Remove the last hand-out
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        title="Remove the last hand-out?"
        confirmLabel="Remove"
        busy={busy}
        onConfirm={() => void remove()}
        onClose={() => setConfirm(false)}
      >
        <p>People may have seen these items. Remove them anyway?</p>
        {mine > 0 && (
          <p className="text-muted-foreground">
            {mine === 1
              ? '1 lock on an item it gave goes too.'
              : `${mine} locks on items it gave go too.`}
          </p>
        )}
      </ConfirmDialog>
    </Sub>
  );
}

/** "Up to how many each?" for Hand out more. */
function HandOutMoreDialog({
  open,
  limit,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  limit: number;
  busy: boolean;
  onConfirm: (upTo: number | 'all') => void;
  onClose: () => void;
}) {
  const [until, setUntil] = useState<'n' | 'all'>('n');
  const [n, setN] = useState(limit + 1);
  const valid = until === 'all' || (n > limit && n <= 100);
  return (
    <ConfirmDialog
      open={open}
      title="Hand out more"
      confirmLabel="Hand out"
      neutral
      busy={busy || !valid}
      onConfirm={() => onConfirm(until === 'all' ? 'all' : n)}
      onClose={onClose}
    >
      <p>Up to how many each?</p>
      <Segmented<'n' | 'all'>
        label="Up to how many each"
        value={until}
        options={[
          { value: 'n', label: 'Up to N' },
          { value: 'all', label: 'Until gone' },
        ]}
        onChange={setUntil}
      />
      {until === 'n' && (
        <label className="flex items-center gap-3 text-sm">
          Up to
          <Input
            type="number"
            inputMode="numeric"
            min={limit + 1}
            max={100}
            aria-label="Most items each person can get"
            className="h-11 w-20 text-base"
            value={n}
            onChange={(e) => setN(Math.round(Number(e.target.value)))}
          />
          items each
        </label>
      )}
      <p className="text-muted-foreground">
        What is already given stays. Items per person changes to match.
      </p>
    </ConfirmDialog>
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

  const [more, setMore] = useState(false);

  /** Shows what a hand-out gave, with a way back right away. */
  function gaveToast(next: OwnerResults) {
    const step = next.run?.steps[next.run.steps.length - 1];
    if (!step) return;
    showToast({
      message: `Handed out ${step.gave} more`,
      undo: () => {
        removeStep(list.id, step.id).catch((e) => showError(messageOf(e)));
      },
    });
  }

  async function handOutMoreNow(upTo: number | 'all') {
    setBusy(true);
    try {
      gaveToast(await handOutMore(list.id, upTo));
      setMore(false);
    } catch (e) {
      showError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function handOut() {
    setBusy(true);
    try {
      gaveToast(await handOutLeftovers(list.id));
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
            <Stat label="Not interested" n={c.unwanted} tone="bad" />
          )}
          {run.locks.length > 0 && (
            <Stat
              label="Locked"
              n={run.locks.length}
              icon={<Lock aria-hidden className="size-3" />}
            />
          )}
        </ul>
        {run.steps.length > 0 && (
          <ul aria-label="Hand-outs" className="text-sm text-muted-foreground">
            {run.steps.map((step, i) => (
              <li key={step.id}>{stepNote(step, i)}</li>
            ))}
          </ul>
        )}
        {c.leftover > 0 && (
          <div className="flex flex-col items-end gap-2">
            <p className="self-start text-sm">
              <span className="font-medium">
                {run.canHandMore
                  ? `Everyone has ${plural(limit ?? 0, many ? 'copy' : 'item')}. ${plural(c.leftover, many ? 'copy' : 'item')} left.`
                  : `${plural(c.leftover, many ? 'copy' : 'item')} left over`}
              </span>
              {run.canHandOut && (
                <span className="text-muted-foreground">
                  {' '}
                  · last resort, within each person’s limit
                </span>
              )}
              {!run.canHandOut && !run.canHandMore && atLimit && (
                <span className="block text-muted-foreground">
                  Everyone has {plural(limit ?? 0, many ? 'copy' : 'item')}.
                  Nobody wants what is left.
                </span>
              )}
            </p>
            {run.canHandMore && limit !== null && (
              <Button
                variant="outline"
                className="h-11"
                disabled={busy}
                onClick={() => setMore(true)}
              >
                <Gift /> Hand out more
              </Button>
            )}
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
      {limit !== null && (
        <HandOutMoreDialog
          key={limit}
          open={more}
          limit={limit}
          busy={busy}
          onConfirm={(upTo) => void handOutMoreNow(upTo)}
          onClose={() => setMore(false)}
        />
      )}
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

function ShareCard({ list, voting }: { list: List; voting?: boolean }) {
  const s = list.settings;
  const [emailAll, setEmailAll] = useState(false);
  const [busy, setBusy] = useState(false);

  function set(change: { resultsShared?: boolean; showEveryone?: boolean }) {
    updateSettings(list.id, change);
    void refreshMyResults(list.id);
  }

  // Sharing and emailing: the email needs the results already shared, so wait for the save.
  async function shareAndEmail() {
    setBusy(true);
    try {
      const res = await api.lists[':id'].$patch({
        param: { id: list.id },
        json: { settings: { resultsShared: true } },
      });
      if (!res.ok) throw await failure(res);
      set({ resultsShared: true });
      await emailResults(list.id);
    } catch (error) {
      showError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    try {
      await emailResults(list.id);
    } catch (error) {
      showError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  function toggleShared() {
    const next = !s.resultsShared;
    if (next && emailAll) return void shareAndEmail();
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
        label={voting ? 'Show everyone’s rankings' : 'Show everyone’s results'}
        hint={
          voting
            ? 'Off: everyone still sees the pick and the group ranking, but not who ranked what.'
            : 'Off: each person sees only what they got.'
        }
        checked={s.showEveryone}
        onChange={(showEveryone) => set({ showEveryone })}
      />
      {!s.resultsShared && (
        <Toggle
          label="Email everyone their results"
          hint="People with an email address get a message when you share. They can stop emails about this list."
          checked={emailAll}
          onChange={setEmailAll}
        />
      )}
      {s.resultsShared && (
        <p className="text-xs text-muted-foreground">
          Rerun, or people who joined since? Email everyone their results again,
          up to 3 times a day. People who stopped emails about this list are
          skipped.
        </p>
      )}
      <div className="flex flex-col items-end gap-2">
        {s.resultsShared && (
          <Button size="lg" variant="outline" disabled={busy} onClick={resend}>
            <Mail /> Email everyone their results
          </Button>
        )}
        <Button
          size="lg"
          variant={s.resultsShared ? 'outline' : 'default'}
          disabled={busy}
          onClick={toggleShared}
        >
          {s.resultsShared ? <EyeOff /> : <Share2 />}
          {s.resultsShared ? 'Hide results' : 'Share results'}
        </Button>
      </div>
    </div>
  );
}

/** Pick one and Pick top N settings: N, unfinished rankings, and Run. */
function VotingSettingsCard({
  list,
  who,
  ran,
  onRan,
}: {
  list: List;
  who: Who[];
  ran: boolean;
  onRan: () => void;
}) {
  const s = list.settings;
  const d = s.draft;
  const topN = s.mode === 'topN';
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [n, setN] = useState(String(s.topN));
  const counted = who.filter((w) =>
    countsInVoting(w.progress, d.includeUnfinished),
  );
  const swipeOnly = counted.filter((w) => !w.progress.placed).length;
  const enough = counted.length >= 2;

  async function run() {
    setConfirm(false);
    setBusy(true);
    try {
      await runDraft(list.id);
      onRan();
    } catch (e) {
      showError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label={topN ? 'Pick top N settings' : 'Pick one settings'}
      className="flex flex-col gap-4"
    >
      <h2 className="text-lg font-semibold tracking-tight">
        {topN ? 'Pick top N settings' : 'Pick one settings'}
      </h2>
      {topN && (
        <Sub
          title="How many to pick"
          hint="Changing it re-cuts the same ranking. No rerun needed."
        >
          <label className="flex items-center gap-3 text-sm">
            Top
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={100}
              aria-label="How many to pick"
              className="h-11 w-20 text-base"
              value={n}
              onChange={(e) => {
                setN(e.target.value);
                const v = Math.round(Number(e.target.value));
                if (v >= 1 && v <= 100) updateSettings(list.id, { topN: v });
              }}
              onBlur={() => setN(String(s.topN))}
            />
          </label>
        </Sub>
      )}
      <Toggle
        label="Include unfinished rankings"
        hint="Count what each person has already decided: items they kept beat items they’re not interested in, and items they placed are in their order. Anything undecided isn’t a vote. Off: only finished rankings count."
        checked={d.includeUnfinished}
        onChange={(includeUnfinished) =>
          updateSettings(list.id, { draft: { ...d, includeUnfinished } })
        }
      />
      <div className="flex flex-col items-end gap-2">
        <p className="self-start text-sm text-muted-foreground">
          {plural(list.items.length, 'item')} · {persons(counted.length)}
          {swipeOnly > 0 ? ` (${swipeOnly} only swiped)` : ''}
        </p>
        {!enough && (
          <p role="status" className="self-start text-sm">
            Need at least 2 people’s rankings
          </p>
        )}
        <Button
          size="lg"
          className="w-full sm:w-auto"
          disabled={busy || !enough}
          onClick={() =>
            ran && s.resultsShared ? setConfirm(true) : void run()
          }
        >
          <Play /> {ran ? 'Run again' : 'Run'}
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        title="Run again?"
        confirmLabel="Run again"
        neutral
        onConfirm={() => void run()}
        onClose={() => setConfirm(false)}
      >
        <p>Results are shared, so everyone will see the new ones.</p>
      </ConfirmDialog>
    </section>
  );
}
