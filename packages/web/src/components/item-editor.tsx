import { ImagePlus, ImageUp, ImageOff, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { hasImage, Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { isImageFile, prepareImage } from '@/lib/images';
import {
  removeItemImage,
  setItemImage,
  updateItem,
  type Item,
} from '@/lib/lists';
import { LIMITS } from 'shared';

/** "Key: value" lines, in order. */
export function detailsToText(details: Item['details']): string {
  return Object.entries(details ?? {})
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
}

export function textToDetails(text: string): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const at = line.indexOf(':');
    const key = (at < 0 ? line : line.slice(0, at)).trim();
    const value = at < 0 ? '' : line.slice(at + 1).trim();
    if (key && value && Object.keys(out).length < LIMITS.detailsPerItem)
      out[key.slice(0, LIMITS.detailKey)] = value.slice(0, LIMITS.detailValue);
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Edit one item: label, copies, details and picture. A bottom sheet on
 * phones, a dialog on desktop. Save applies the text fields; the picture
 * buttons act at once. Remove item is immediate (the page shows an undo toast).
 */
export function ItemEditor({
  listId,
  item,
  onClose,
  onRemove,
}: {
  listId: string;
  /** The item to edit, read fresh from the list; null closes it. */
  item: Item | null;
  onClose: () => void;
  onRemove: (item: Item) => void;
}) {
  return (
    <AnimatePresence>
      {item && (
        <motion.div
          key={item.id}
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 md:items-center md:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            role="dialog"
            aria-modal
            aria-label={`Edit ${item.label}`}
            className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border bg-background md:max-w-md md:rounded-2xl"
            initial={{ y: 48 }}
            animate={{ y: 0 }}
            exit={{ y: 48 }}
            transition={{ duration: 0.16 }}
          >
            <EditorBody
              listId={listId}
              item={item}
              onClose={onClose}
              onRemove={onRemove}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function EditorBody({
  listId,
  item,
  onClose,
  onRemove,
}: {
  listId: string;
  item: Item;
  onClose: () => void;
  onRemove: (item: Item) => void;
}) {
  const [label, setLabel] = useState(item.label);
  const [copies, setCopies] = useState(String(item.copies ?? 1));
  const [details, setDetails] = useState(detailsToText(item.details));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function save() {
    const trimmed = label.trim();
    if (!trimmed) return setError('Give the item a name.');
    const n = Math.round(Number(copies));
    if (!Number.isFinite(n) || n < 1 || n > LIMITS.copiesPerItem)
      return setError(`Copies is a number from 1 to ${LIMITS.copiesPerItem}.`);
    const nextDetails = textToDetails(details);
    const change: Parameters<typeof updateItem>[2] = {};
    if (trimmed !== item.label)
      change.label = trimmed.slice(0, LIMITS.itemLabel);
    if (n !== (item.copies ?? 1)) change.copies = n;
    if (detailsToText(nextDetails ?? undefined) !== detailsToText(item.details))
      change.details = nextDetails;
    if (Object.keys(change).length > 0) updateItem(listId, item.id, change);
    onClose();
  }

  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await job();
    } catch {
      setError('Could not change the picture.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-3">
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">
          Edit item
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11"
          onClick={onClose}
          aria-label="Close"
        >
          <X />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Name
          <Input
            className="h-12 text-base"
            value={label}
            maxLength={LIMITS.itemLabel}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Copies
          <Input
            className="h-12 w-28 text-base"
            inputMode="numeric"
            value={copies}
            onChange={(e) => setCopies(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Details
          <Textarea
            className="min-h-24 text-base"
            placeholder={'One per line, like\nSet number: 10497'}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        </label>
        <div className="flex items-center gap-3">
          <Thumb item={item} className="size-14 shrink-0" />
          <div className="grid flex-1 grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="min-w-0 px-2"
              disabled={busy}
              onClick={() => picker.current?.click()}
            >
              {hasImage(item) ? <ImageUp /> : <ImagePlus />}
              {hasImage(item) ? 'Replace' : 'Add image'}
            </Button>
            {hasImage(item) && (
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="min-w-0 px-2"
                disabled={busy}
                onClick={() => void run(() => removeItemImage(listId, item.id))}
              >
                <ImageOff /> Remove
              </Button>
            )}
          </div>
          <input
            ref={picker}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              void run(async () => {
                if (!isImageFile(file)) throw new Error('not an image');
                await setItemImage(listId, item.id, await prepareImage(file));
              });
            }}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Button
          type="button"
          variant="destructive"
          className="h-11 px-3"
          onClick={() => onRemove(item)}
        >
          <Trash2 /> Remove item
        </Button>
        <Button type="submit" size="lg">
          Save
        </Button>
      </div>
    </form>
  );
}
