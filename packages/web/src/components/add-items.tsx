import { LoaderCircle, Plus, Upload, X } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from 'react';
import { ImportSheet } from '@/components/import-sheet';
import { Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { queueAdd } from '@/lib/add-queue';
import { messageOf } from '@/lib/api';
import {
  isImageFile,
  nameFromFile,
  prepareImage,
  previewUrls,
} from '@/lib/images';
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

function addedToast(listId: string, added: Item[]) {
  showToast({
    message: `Added ${plural(added.length)}`,
    undo: () => removeAdded(listId, added),
  });
}

/**
 * The end of the item list: a row to type items into (Enter adds and stays
 * for the next one; pasting several lines adds them all), and Import for
 * files.
 */
export function AddItems({ listId, items }: { listId: string; items: Item[] }) {
  const [text, setText] = useState('');
  /** A pasted picture waiting for its name. */
  const [picture, setPicture] = useState<NewItem | 'preparing' | null>(null);
  const [sending, setSending] = useState<Sending[]>([]);
  const [importing, setImporting] = useState(false);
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

  async function sendMany(newItems: NewItem[]) {
    try {
      addedToast(listId, await send(newItems));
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
    if (picture && picture !== 'preparing')
      for (const url of Object.values(picture.photo ?? {}))
        URL.revokeObjectURL(url);
    setPicture(null);
  }

  async function pasteImages(files: File[]) {
    const prepare = async (file: File): Promise<NewItem> => {
      const upload = await prepareImage(file);
      // A copied picture is usually just called "image.png".
      const name = nameFromFile(file);
      return {
        label: /^image$/i.test(name) ? 'Picture' : name,
        upload,
        photo: previewUrls(upload),
      };
    };
    try {
      if (files.length > 1) {
        await sendMany(await Promise.all(files.map(prepare)));
        return;
      }
      discardPicture();
      setPicture('preparing');
      const item = await prepare(files[0]!);
      setPicture(item);
      if (item.label !== 'Picture') {
        setText((now) => now || item.label);
        requestAnimationFrame(() => field.current?.select());
      }
    } catch {
      setPicture(null);
      showError("Couldn't read that picture.");
    }
  }

  function paste(e: ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData('text/plain');
    const files = [...e.clipboardData.files].filter(isImageFile);
    const kind = pasteKind(
      pasted,
      files.map((f) => f.name),
    );
    if (kind === 'native') return;
    e.preventDefault();
    if (kind === 'images') return void pasteImages(files);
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
          className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg border border-dashed p-2 focus-within:border-solid focus-within:border-ring focus-within:bg-card focus-within:ring-1 focus-within:ring-ring"
        >
          {picture === null ? (
            <label
              htmlFor="add-item"
              className="flex size-10 shrink-0 items-center justify-center text-muted-foreground"
            >
              <Plus className="size-5" />
            </label>
          ) : picture === 'preparing' ? (
            <span className="flex size-10 shrink-0 items-center justify-center text-muted-foreground">
              <LoaderCircle className="size-5 animate-spin" />
            </span>
          ) : (
            <span className="relative size-10 shrink-0">
              <Thumb item={picture} className="size-10" />
              <button
                type="button"
                aria-label="Remove pasted picture"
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
              picture
                ? 'Name this picture'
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
      {importing && (
        <ImportSheet
          onAdd={async (newItems) => addedToast(listId, await send(newItems))}
          onClose={() => setImporting(false)}
        />
      )}
    </div>
  );
}
