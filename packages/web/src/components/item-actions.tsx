import {
  ArrowUpDown,
  Check,
  ListPlus,
  ListRestart,
  ThumbsDown,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { parseMoveTo } from '@/lib/move-to';

/**
 * A grid of 48px buttons for the results page's item sheet. They only change
 * this person's own ranking; editing the item itself is on the edit screen.
 */
export function ItemActions({
  rank,
  count,
  onRankAgain,
  onMove,
  onOut,
  onBack,
  keepLabel,
}: {
  /** 1-based rank, for a ranked item that can be moved and ranked again. */
  rank?: number;
  count: number;
  onRankAgain?: () => void;
  onMove?: (index: number) => void;
  onOut?: () => void;
  /** For items in "Not interested": put it back, to be ranked. */
  onBack?: () => void;
  /** True while a narrow-down pass is running: the item is kept, not queued to rank. */
  keepLabel?: boolean;
}) {
  const [moveError, setMoveError] = useState('');
  return (
    <>
      <div className="grid grid-cols-2 gap-2 [&>*:last-child:nth-child(odd)]:col-span-2">
        {onRankAgain && (
          <Button size="lg" className={CELL} onClick={onRankAgain}>
            <ListRestart /> Rank again
          </Button>
        )}
        {onMove && rank !== undefined && (
          <MoveTo
            count={count}
            onMove={onMove}
            error={moveError}
            setError={setMoveError}
          />
        )}
        {onBack && (
          <Button variant="outline" size="lg" className={CELL} onClick={onBack}>
            {keepLabel ? <Check /> : <ListPlus />}
            {keepLabel ? 'Keep' : 'Rank it'}
          </Button>
        )}
        {onOut && (
          <Button variant="outline" size="lg" className={CELL} onClick={onOut}>
            <ThumbsDown /> Not interested
          </Button>
        )}
      </div>
      {moveError && (
        <p role="alert" className="text-center text-sm text-destructive">
          {moveError}
        </p>
      )}
    </>
  );
}

/** A grid cell: 48px tall, text may wrap on a narrow phone. */
const CELL = 'min-w-0 whitespace-normal px-2 text-center leading-tight';

/** "Move to…" is a button until tapped, then the same cell becomes a number field and a ✓. */
function MoveTo({
  count,
  onMove,
  error,
  setError,
}: {
  count: number;
  onMove: (index: number) => void;
  error: string;
  setError: (error: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  function close() {
    setOpen(false);
    setText('');
    setError('');
  }
  function go() {
    const result = parseMoveTo(text, count);
    if (!result.ok) return setError(result.error);
    setError('');
    onMove(result.index);
  }
  if (!open)
    return (
      <Button
        variant="outline"
        size="lg"
        className={CELL}
        onClick={() => setOpen(true)}
      >
        <ArrowUpDown /> Move to…
      </Button>
    );
  return (
    <form
      noValidate
      className="flex h-12 min-w-0 gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <input
        autoFocus
        data-own-escape
        aria-label={`Move to rank (1 to ${count})`}
        inputMode="numeric"
        pattern="[0-9]*"
        placeholder={`1–${count}`}
        value={text}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          setText(e.target.value);
          setError('');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
          }
        }}
        onBlur={close}
        className="h-12 min-w-0 flex-1 rounded-md border bg-card px-2 text-center text-base tabular-nums focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      />
      <Button
        type="submit"
        size="icon"
        className="size-12 shrink-0"
        aria-label="Move"
        // keep the field focused so tapping ✓ doesn't blur (and close) it
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
      >
        <Check />
      </Button>
    </form>
  );
}
