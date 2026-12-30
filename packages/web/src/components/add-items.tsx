import { ImagePlus, LoaderCircle, Upload, X } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from 'react';
import { ImportSheet } from '@/components/import-sheet';
import { NamePhotos } from '@/components/name-photos';
import { Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { queueAdd } from '@/lib/add-queue';
import { messageOf } from '@/lib/api';
import { isImageFile, prepareImage, previewUrls } from '@/lib/images';
import { parseLines } from '@/lib/import';
import {
  finishRemove,
  removeFromList,
  type Item,
  type NewItem,
} from '@/lib/lists';
import { pasteKind } from '@/lib/paste';
import { refreshPeople } from '@/lib/people';
import { closeToast, showError, showToast } from '@/lib/toast';
import { cn } from '@/lib/utils';

/** Items on their way to the server, shown faded until the list has them. */
interface Sending {
  key: number;
  items: NewItem[];
  /** Set once saved: the rows hide as soon as the list holds these. */
  ids?: string[];
}

let nextKey = 0;

const plural = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

/** Take back a batch just added: the same removal as removing each item. */
function removeAdded(listId: string, added: Item[]) {
  for (const item of added) removeFromList(listId, item.id);
  void (async () => {
    for (const item of added) await finishRemove(listId, item);
    await refreshPeople(listId);
  })();
}

function addedToast(listId: string, added: Item[], note = '') {
  showToast({
    message: `Added ${plural(added.length)}${note}`,
    undo: () => removeAdded(listId, added),
  });
}

/**
 * Files dragged from the computer onto the page go to `onFiles`, unless
 * something open over the page is in the way. True while they are over it.
 */
function useFileDrop(onFiles: (files: File[]) => void): boolean {
  const [dragging, setDragging] = useState(false);
  const handle = useRef(onFiles);
  useEffect(() => {
    handle.current = onFiles;
  });
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      e.dataTransfer?.types.includes('Files') ?? false;
    const covered = () =>
      document.querySelector('[role="dialog"], dialog[open]') !== null;
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      // Otherwise the browser opens the file in place of the app.
      e.preventDefault();
      setDragging(!covered());
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      setDragging(false);
      // Already taken by a drop target of its own (the Import sheet).
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      if (!covered()) handle.current([...e.dataTransfer!.files]);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return dragging;
}

/**
 * The end of the item list: a row to type items into (Enter adds and stays
 * for the next one; pasting several lines adds them all) with a button for
 * photos, and Import for spreadsheets.
 */
export function AddItems({ listId, items }: { listId: string; items: Item[] }) {
  const [text, setText] = useState('');
  /** A photo waiting in the row for its name. */
  const [picture, setPicture] = useState<NewItem | 'preparing' | null>(null);
  const [sending, setSending] = useState<Sending[]>([]);
  const [importing, setImporting] = useState(false);
  /** Several photos being named one at a time. */
  const [naming, setNaming] = useState<File[] | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** Only the latest photo chosen for the row may land in it. */
  const chosen = useRef(0);
  const field = useRef<HTMLInputElement>(null);
  const empty = items.length === 0 && sending.length === 0;

  // Keep the field in view as the list grows above it.
  const count = items.length + sending.length;
  const lastCount = useRef(count);
  useEffect(() => {
    if (count > lastCount.current && document.activeElement === field.current)
      field.current?.scrollIntoView({ block: 'nearest' });
    lastCount.current = count;
  }, [count]);

  async function send(newItems: NewItem[]): Promise<Item[]> {
    const key = ++nextKey;
    const drop = () => setSending((all) => all.filter((s) => s.key !== key));
    setSending((all) => [...all, { key, items: newItems }]);
    try {
      const added = await queueAdd(listId, newItems);
      const ids = added.map((i) => i.id);
      setSending((all) => all.map((s) => (s.key === key ? { ...s, ids } : s)));
      setTimeout(drop, 100);
      return added;
    } catch (e) {
      drop();
      throw e;
    }
  }

  /** `note` adds to the toast: what was left out. */
  async function sendMany(newItems: NewItem[], note?: string) {
    try {
      addedToast(listId, await send(newItems), note);
    } catch (e) {
      showError(messageOf(e));
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (picture === 'preparing') return;
    const typed = text.trim();
    const item = picture
      ? { ...picture, label: typed || picture.label }
      : parseLines(typed)[0];
    if (!item) return;
    setText('');
    setPicture(null);
    send([item]).catch((error: unknown) => {
      // Give the words back, unless something new is being typed.
      setText((now) => now || typed);
      if (item.upload) setPicture((now) => now ?? item);
      showError(`Couldn't add ${item.label}: ${messageOf(error)}`);
    });
  }

  function discardPicture() {
    chosen.current++;
    if (picture && picture !== 'preparing')
      for (const url of Object.values(picture.photo ?? {}))
        URL.revokeObjectURL(url);
    setPicture(null);
  }

  /** One photo waits in the row for its name. */
  async function holdPhoto(file: File) {
    discardPicture();
    const turn = chosen.current;
    setPicture('preparing');
    field.current?.focus();
    try {
      const upload = await prepareImage(file);
      if (turn !== chosen.current) return;
      setPicture({ label: 'Photo', upload, photo: previewUrls(upload) });
    } catch (error) {
      if (turn !== chosen.current) return;
      setPicture(null);
      showError(`Couldn't add that picture. ${messageOf(error)}`);
    }
  }

  /** Photos from the button, a paste or a drop. */
  function takePhotos(files: File[]) {
    if (files.length === 1) return void holdPhoto(files[0]!);
    if (files.length === 0) return;
    // The toast would cover the next step.
    closeToast();
    setNaming(files);
  }

  const dragging = useFileDrop((files) => {
    const photos = files.filter(isImageFile);
    if (photos.length > 0) takePhotos(photos);
    else
      showError('Only photos can be dropped here. Spreadsheets go in Import.');
  });

  function paste(e: ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData('text/plain');
    const files = [...e.clipboardData.files].filter(isImageFile);
    const kind = pasteKind(
      pasted,
      files.map((f) => f.name),
    );
    if (kind === 'native') return;
    e.preventDefault();
    if (kind === 'images') return takePhotos(files);
    // What was already typed joins the first and last pasted lines.
    const { selectionStart, selectionEnd } = e.currentTarget;
    const all =
      text.slice(0, selectionStart ?? text.length) +
      pasted +
      text.slice(selectionEnd ?? text.length);
    setText('');
    void sendMany(parseLines(all));
  }

  const known = new Set(items.map((i) => i.id));
  const waiting = sending.filter((s) => !s.ids?.every((id) => known.has(id)));

  return (
    <div className="flex flex-col gap-1.5">
      {waiting.length > 0 && (
        <ul aria-label="Adding" className="flex flex-col gap-1.5">
          {waiting.flatMap((s) =>
            s.items.map((item, i) => (
              <li
                key={`${s.key}-${i}`}
                className="flex min-h-14 items-center gap-3 rounded-lg border bg-card p-2 opacity-50"
              >
                <Thumb item={item} className="size-10 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
              </li>
            )),
          )}
        </ul>
      )}
      <div className="flex items-stretch gap-1.5">
        <form
          onSubmit={submit}
          className={cn(
            'flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg border border-dashed p-2 focus-within:border-solid focus-within:border-ring focus-within:bg-card focus-within:ring-1 focus-within:ring-ring',
            dragging && 'border-primary bg-accent',
          )}
        >
          {picture === null ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Add photos"
              title="Add photos"
              className="shrink-0 text-muted-foreground hover:text-foreground [&_svg]:size-5"
              onClick={() => picker.current?.click()}
            >
              <ImagePlus />
            </Button>
          ) : picture === 'preparing' ? (
            <span className="flex size-10 shrink-0 items-center justify-center text-muted-foreground">
              <LoaderCircle className="size-5 animate-spin" />
            </span>
          ) : (
            <span className="relative size-10 shrink-0">
              <Thumb item={picture} className="size-10" />
              <button
                type="button"
                aria-label="Remove photo"
                onPointerDown={(e) => e.preventDefault()}
                onClick={discardPicture}
                className="absolute -top-2 -right-2 flex size-6 cursor-pointer items-center justify-center rounded-full border bg-background shadow"
              >
                <X className="size-3.5" />
              </button>
            </span>
          )}
          <input
            id="add-item"
            ref={field}
            aria-label="Add item"
            autoFocus={empty}
            autoComplete="off"
            enterKeyHint="enter"
            className="h-10 min-w-0 flex-1 scroll-mb-36 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            placeholder={
              dragging
                ? 'Drop photos here'
                : picture
                  ? 'Name this photo'
                  : empty
                    ? 'Add or paste items'
                    : 'Add item'
            }
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={paste}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              setText('');
              discardPicture();
              e.currentTarget.blur();
            }}
          />
          {(text.trim() !== '' || (picture && picture !== 'preparing')) && (
            <Button
              type="submit"
              size="sm"
              className="h-10"
              // Keep the field, and the phone keyboard, where they are.
              onPointerDown={(e) => e.preventDefault()}
            >
              Add
            </Button>
          )}
        </form>
        <Button
          type="button"
          variant="ghost"
          className="h-auto px-3 text-muted-foreground"
          onClick={() => {
            // The toast would sit on top of the sheet.
            closeToast();
            setImporting(true);
          }}
        >
          <Upload /> Import
        </Button>
      </div>
      <input
        ref={picker}
        type="file"
        multiple
        accept="image/*"
        aria-label="Choose photos"
        className="hidden"
        onChange={(e) => {
          takePhotos([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      {importing && (
        <ImportSheet
          onAdd={async (newItems) => addedToast(listId, await send(newItems))}
          onPhotos={(files) => {
            setImporting(false);
            takePhotos(files);
          }}
          onClose={() => setImporting(false)}
        />
      )}
      {naming && (
        <NamePhotos
          files={naming}
          onCancel={() => setNaming(null)}
          onDone={(newItems, problems) => {
            setNaming(null);
            const left = problems.length;
            if (left === 0) void sendMany(newItems);
            else if (newItems.length === 0)
              showError(`Couldn't add those pictures. ${problems[0]}`);
            else void sendMany(newItems, ` · ${left} left out: ${problems[0]}`);
          }}
        />
      )}
    </div>
  );
}
