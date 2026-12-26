import {
  ArrowUpDown,
  ImagePlus,
  ImageUp,
  ListRestart,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { parseMoveTo } from '@/lib/move-to';

/** Full-width (48px) buttons for the results page's item sheet. */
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
  return (
    <>
      {onRankAgain && (
        <Button variant="secondary" size="lg" onClick={onRankAgain}>
          <ListRestart /> Rank again
        </Button>
      )}
      {onMove && rank !== undefined && (
        <MoveTo rank={rank} count={count} onMove={onMove} />
      )}
      {onBack && (
        <Button variant="secondary" size="lg" onClick={onBack}>
          <Undo2 /> Move back
        </Button>
      )}
      <ImageButton hasImage={hasImage} onImage={onImage} />
      {onOut && (
        <Button variant="secondary" size="lg" onClick={onOut}>
          <X /> Not interested
        </Button>
      )}
      <SureButton label="Remove" onConfirm={onRemove} />
    </>
  );
}

function MoveTo({
  rank,
  count,
  onMove,
}: {
  rank: number;
  count: number;
  onMove: (index: number) => void;
}) {
  const [text, setText] = useState(String(rank));
  const [error, setError] = useState('');
  function go() {
    const result = parseMoveTo(text, count);
    if (!result.ok) return setError(result.error);
    setError('');
    onMove(result.index);
  }
  return (
    <form
      noValidate
      className="flex flex-col gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <div className="flex items-center gap-2">
        <label
          htmlFor="move-to"
          className="flex shrink-0 items-center gap-2 text-base font-medium"
        >
          <ArrowUpDown className="size-4" /> Move to #
        </label>
        <input
          id="move-to"
          type="number"
          inputMode="numeric"
          min={1}
          max={count}
          value={text}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setError('');
          }}
          className="h-12 min-w-0 flex-1 rounded-md border bg-card px-3 text-center text-base tabular-nums focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        />
        <Button type="submit" size="lg" variant="secondary">
          Go
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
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
        variant="secondary"
        size="lg"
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
      size="lg"
      className={sure ? 'bg-destructive/10' : undefined}
      onClick={() => (sure ? onConfirm() : setSure(true))}
    >
      <Trash2 /> {sure ? 'Sure?' : label}
    </Button>
  );
}
