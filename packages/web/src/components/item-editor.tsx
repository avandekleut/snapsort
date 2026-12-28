import { ImageOff, Link2, Upload, RotateCcw, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { hasImage, Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import { isImageFile, prepareImage } from '@/lib/images';
import { isHttpsLink, setItemLink } from '@/lib/item-link';
import { rerankForEveryone } from '@/lib/people';
import { showNote } from '@/lib/toast';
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
  hasOthers = false,
  onClose,
  onRemove,
}: {
  listId: string;
  /** The item to edit, read fresh from the list; null closes it. */
  item: Item | null;
  /** Other people rank this list: offer to ask them to place the item again. */
  hasOthers?: boolean;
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
              hasOthers={hasOthers}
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
  hasOthers,
  onClose,
  onRemove,
}: {
  listId: string;
  item: Item;
  hasOthers: boolean;
  onClose: () => void;
  onRemove: (item: Item) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [askBusy, setAskBusy] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  async function askEveryone() {
    setAskBusy(true);
    setAskError(null);
    try {
      await rerankForEveryone(listId, item.id);
      setAsking(false);
      showNote(`Everyone will place ${item.label} again`);
    } catch (e) {
      setAskError(messageOf(e));
    } finally {
      setAskBusy(false);
    }
  }

  const [label, setLabel] = useState(item.label);
  const [copies, setCopies] = useState(String(item.copies ?? 1));
  const [details, setDetails] = useState(detailsToText(item.details));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  // The pasted link: null while the link field is closed.
  const [link, setLink] = useState<string | null>(null);
  const [brokenLink, setBrokenLink] = useState<string | null>(null);
  const typed = (link ?? '').trim();
  const linkOk = isHttpsLink(typed);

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
    if (link !== null && typed !== '' && !linkOk)
      return setError('A picture link starts with https://');
    if (Object.keys(change).length > 0) updateItem(listId, item.id, change);
    if (link !== null && linkOk && typed !== item.image)
      setItemLink(listId, item.id, typed);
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
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Picture</span>
          <div className="flex items-center gap-3">
            {linkOk && brokenLink !== typed ? (
              <img
                src={typed}
                alt=""
                onError={() => setBrokenLink(typed)}
                className="size-14 shrink-0 rounded-md bg-muted object-cover"
              />
            ) : (
              <Thumb item={item} className="size-14 shrink-0" />
            )}
            <div className="grid flex-1 grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="min-w-0 px-2"
                disabled={busy}
                onClick={() => picker.current?.click()}
              >
                <Upload /> Upload
              </Button>
              <Button
                type="button"
                variant={link !== null ? 'secondary' : 'outline'}
                size="lg"
                className="min-w-0 px-2"
                disabled={busy}
                onClick={() =>
                  setLink(link === null ? (item.image ?? '') : null)
                }
              >
                <Link2 /> Paste link
              </Button>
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
                  setLink(null);
                });
              }}
            />
          </div>
          {link !== null && (
            <div className="flex flex-col gap-1">
              <Input
                className="h-12 text-base"
                type="url"
                inputMode="url"
                autoFocus
                placeholder="https://"
                aria-label="Picture link"
                value={link}
                onChange={(e) => setLink(e.target.value)}
              />
              {typed !== '' && !linkOk && (
                <p className="text-xs text-destructive">
                  A picture link starts with https://
                </p>
              )}
              {linkOk && brokenLink === typed && (
                <p className="text-xs text-muted-foreground">
                  Couldn’t load this image. You can still save the link.
                </p>
              )}
            </div>
          )}
          {hasImage(item) && (
            <Button
              type="button"
              variant="ghost"
              className="h-11 self-start px-3"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await removeItemImage(listId, item.id);
                  setLink(null);
                })
              }
            >
              <ImageOff /> Remove picture
            </Button>
          )}
        </div>
        {hasOthers && (
          <div className="flex flex-col gap-1">
            <Button
              type="button"
              variant="outline"
              className="h-11 self-start"
              onClick={() => {
                setAskError(null);
                setAsking(true);
              }}
            >
              <RotateCcw /> Ask everyone to re-rank this item
            </Button>
            <p className="text-xs text-muted-foreground">
              Use it after changing what the item is. Everyone, you too, places
              it again.
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <ConfirmDialog
        open={asking}
        title={`Ask everyone to re-rank ${item.label}?`}
        confirmLabel="Ask everyone"
        busy={askBusy}
        error={askError}
        onConfirm={() => void askEveryone()}
        onClose={() => setAsking(false)}
      >
        <p>
          It leaves everyone’s ranking and goes back to waiting. Each person
          places it again; the rest of their ranking stays.
        </p>
      </ConfirmDialog>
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
