import { Link } from '@tanstack/react-router';
import { ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { estimateQuestions } from '@/lib/insertion';
import { narrowChoice, rankAllChoice } from '@/lib/labels';
import { chooseRanking, PASS_THRESHOLD, type List } from '@/lib/lists';

/**
 * Shown once per list, before the first question: narrow the items down with
 * a keep or skip pass first, or rank them all. The highlighted choice is the
 * one suggested for the list's size.
 */
export function ChoiceScreen({ list }: { list: List }) {
  const n = list.triage?.queue.length ?? 0;
  const narrowFirst = n > PASS_THRESHOLD;
  return (
    <div className="fixed inset-0 z-30 flex h-dvh flex-col overflow-y-auto bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      <header className="shrink-0 px-3 pt-2 text-sm">
        <Link
          to="/lists/$listId"
          params={{ listId: list.id }}
          className="inline-flex items-center gap-1 font-medium hover:underline"
        >
          <ChevronLeft className="size-4 shrink-0" />
          <span className="truncate">{list.name}</span>
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 p-6">
        <h1 className="text-center text-2xl font-semibold tracking-tight text-balance">
          How do you want to start?
        </h1>
        <div className="flex flex-col gap-3">
          <Choice
            primary={narrowFirst}
            label={narrowChoice.label}
            hint={narrowChoice.hint(n)}
            onClick={() => chooseRanking(list.id, 'narrow')}
          />
          <Choice
            primary={!narrowFirst}
            label={rankAllChoice.label(n)}
            hint={rankAllChoice.hint(
              estimateQuestions(n + list.sort.sorted.length),
            )}
            onClick={() => chooseRanking(list.id, 'all')}
          />
        </div>
      </main>
    </div>
  );
}

function Choice({
  primary,
  label,
  hint,
  onClick,
}: {
  primary: boolean;
  label: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <Button
      variant={primary ? 'default' : 'secondary'}
      className="h-auto min-h-16 flex-col gap-0.5 px-4 py-3 whitespace-normal"
      onClick={onClick}
    >
      <span className="text-base font-semibold">{label}</span>
      <span
        className={
          primary
            ? 'text-sm font-normal opacity-85'
            : 'text-sm font-normal text-muted-foreground'
        }
      >
        {hint}
      </span>
    </Button>
  );
}
