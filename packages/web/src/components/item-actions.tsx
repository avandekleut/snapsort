import {
  ArrowUpDown,
  Check,
  ImagePlus,
  ImageUp,
  ListRestart,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { parseMoveTo } from '@/lib/move-to';

/** A 2×2 grid of 48px buttons, then a small Remove, for the results page's item sheet. */
export function ItemActions({
  rank,
  count,
  hasImage,
  onRankAgain,
  onMove,
  onImage,
  onOut,
  onBack,
  onRemove,
}: {
  /** 1-based rank, for a ranked item that can be moved and ranked again. */
  rank?: number;
  count: number;
  hasImage: boolean;
  onRankAgain?: () => void;
  onMove?: (index: number) => void;
  onImage: (file: File) => Promise<void>;
  onOut?: () => void;
  /** For items in "Not interested": put it back in the ranking. */
  onBack?: () => void;
  onRemove: () => void;
}) {
  const [moveError, setMoveError] = useState('');
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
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
            <Undo2 /> Move back
          </Button>
        )}
        <ImageButton hasImage={hasImage} onImage={onImage} />
        {onOut && (
          <Button variant="outline" size="lg" className={CELL} onClick={onOut}>
            <X /> Not interested
          </Button>
        )}
      </div>
      {moveError && (
        <p role="alert" className="text-center text-sm text-destructive">
          {moveError}
        </p>
      )}
      <SureButton label="Remove" onConfirm={onRemove} />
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

function ImageButton({
  hasImage,
  onImage,
}: {
  hasImage: boolean;
  onImage: (file: File) => Promise<void>;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setFailed(false);
    try {
      await onImage(file);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="outline"
        size="lg"
        className={CELL}
        disabled={busy}
        onClick={() => picker.current?.click()}
      >
        {hasImage ? <ImageUp /> : <ImagePlus />}
        {failed
          ? 'Could not read that image'
          : hasImage
            ? 'Replace image'
            : 'Add image'}
      </Button>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </>
  );
}

/** Two taps: the first asks "Sure?", the second does it. Resets after a few seconds. */
function SureButton({
  label,
  onConfirm,
}: {
  label: string;
  onConfirm: () => void;
}) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => setSure(false), 3000);
    return () => clearTimeout(timer);
  }, [sure]);
  return (
    <Button
      variant="destructive"
      className={cn(
        'mx-auto mt-4 h-10 px-4 text-sm',
        sure && 'bg-destructive/10',
      )}
      onClick={() => (sure ? onConfirm() : setSure(true))}
    >
      <Trash2 /> {sure ? 'Sure?' : label}
    </Button>
  );
}
