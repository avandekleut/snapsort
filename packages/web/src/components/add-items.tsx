import { FileSpreadsheet, ImagePlus, LoaderCircle } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from 'react';
import { ImportSheet } from '@/components/import-sheet';
import { TILE } from '@/components/item-row';
import { hasImage, Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { queueAdd } from '@/lib/add-queue';
import { messageOf } from '@/lib/api';
import { isImageFile, prepareImage, previewUrls } from '@/lib/images';
import {
  buildItems,
  importNotes,
  isSpreadsheetFile,
  needsColumns,
  parseLines,
  readFile,
  type Table,
} from '@/lib/import';
import {
  finishRemove,
  getList,
  removeFromList,
  type Item,
  type NewItem,
} from '@/lib/lists';
import { pasteKind } from '@/lib/paste';
import { refreshPeople } from '@/lib/people';
import { defaultLabels } from '@/lib/photos';
import type { RowSize } from '@/lib/row-size';
import { closeToast, showError, showToast } from '@/lib/toast';
import { cn } from '@/lib/utils';

/** Items on their way to the server, shown faded until the list has them. */
interface Sending {
  key: number;
  items: NewItem[];
  /** Photos show larger, with a spinner until each is resized. */
  photos: boolean;
  /** Set once saved: the rows hide as soon as the list holds these. */
  ids?: string[];
}

let nextKey = 0;

const plural = (n: number, what = 'item') =>
  `${n} ${what}${n === 1 ? '' : 's'}`;

/** Take back a batch just added: the same removal as removing each item. */
function removeAdded(listId: string, added: Item[]) {
  for (const item of added) removeFromList(listId, item.id);
  void (async () => {
    for (const item of added) await finishRemove(listId, item);
    await refreshPeople(listId);
  })();
}

function addedToast(listId: string, added: Item[], what = 'item', note = '') {
  showToast({
    message: `Added ${plural(added.length, what)}${note}`,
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
 * photos, which become items at once, and under it a link to import a
 * spreadsheet.
 */
export function AddItems({
  listId,
  items,
  size,
}: {
  listId: string;
  items: Item[];
  /** Rows on their way look like the list's own. */
  size: RowSize;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState<Sending[]>([]);
  /** A file with columns to say something about, waiting in the sheet. */
  const [importing, setImporting] = useState<{
    name: string;
    table: Table;
  } | null>(null);
  const [reading, setReading] = useState(false);
  /** Photo items just added, until the first one's name field has focus. */
  const [toName, setToName] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const empty = items.length === 0 && sending.length === 0;

  const known = new Set(items.map((i) => i.id));
  const waiting = sending.filter((s) => !s.ids?.every((id) => known.has(id)));

  // Keep the field in view as the list grows above it.
  const count = items.length + sending.length;
  const lastCount = useRef(count);
  useEffect(() => {
    if (count > lastCount.current && document.activeElement === field.current)
      field.current?.scrollIntoView({ block: 'nearest' });
    lastCount.current = count;
  }, [count]);

  useEffect(() => {
    if (!toName || !items.some((i) => i.id === toName)) return;
    setToName(null);
    const active = document.activeElement;
    // Don't pull the cursor away from something being typed.
    if (
      active instanceof HTMLInputElement &&
      (active.value || active.dataset.nameField)
    )
      return;
    if (document.querySelector('[role="dialog"], dialog[open]')) return;
    document
      .querySelector<HTMLInputElement>(`input[data-name-field="${toName}"]`)
      ?.focus({ preventScroll: true });
  }, [toName, items]);

  /** Add in turn, showing `shown` faded until the list has the items. */
  async function send(
    shown: NewItem[],
    make: NewItem[] | (() => Promise<NewItem[]>) = shown,
    key = ++nextKey,
  ): Promise<Item[]> {
    const drop = () => setSending((all) => all.filter((s) => s.key !== key));
    setSending((all) => [
      ...all,
      { key, items: shown, photos: typeof make === 'function' },
    ]);
    try {
      const added = await queueAdd(listId, make);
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
    const typed = text.trim();
    const item = parseLines(typed)[0];
    if (!item) return;
    setText('');
    send([item]).catch((error: unknown) => {
      // Give the words back, unless something new is being typed.
      setText((now) => now || typed);
      showError(`Couldn't add ${item.label}: ${messageOf(error)}`);
    });
  }

  /**
   * Photos become items at once, in order: called `name` (one photo, typed
   * beforehand), else "Item N". Ones that can't be read are left out.
   */
  async function addPhotos(files: File[], name: string) {
    const key = ++nextKey;
    const labels = (n: number, more: string[] = []) =>
      name
        ? [name]
        : defaultLabels(n, [
            ...(getList(listId)?.items ?? []).map((i) => i.label),
            ...more,
          ]);
    const provisional = labels(
      files.length,
      waiting.flatMap((s) => s.items.map((i) => i.label)),
    );
    let shown: NewItem[] = provisional.map((label) => ({ label }));
    const show = () =>
      setSending((all) =>
        all.map((s) => (s.key === key ? { ...s, items: shown } : s)),
      );
    const ready: Omit<NewItem, 'label'>[] = [];
    const problems: string[] = [];
    // One at a time: a phone's photos are large.
    const prepared = (async () => {
      let at = 0;
      for (const file of files) {
        try {
          const upload = await prepareImage(file);
          const picture = { upload, photo: previewUrls(upload) };
          ready.push(picture);
          const index = at++;
          shown = shown.map((item, i) =>
            i === index ? { ...item, ...picture } : item,
          );
        } catch (error) {
          problems.push(messageOf(error));
          shown = shown.filter((_, i) => i !== at);
        }
        show();
      }
    })();
    try {
      const added = await send(
        shown,
        async () => {
          await prepared;
          // Numbered now that everything added before is on the list.
          const names = labels(ready.length);
          return ready.map((picture, i) => ({ ...picture, label: names[i]! }));
        },
        key,
      );
      const left = problems.length;
      if (added.length === 0) {
        setText((now) => now || name);
        showError(
          `Couldn't add ${files.length === 1 ? 'that picture' : 'those pictures'}. ${problems[0]}`,
        );
        return;
      }
      addedToast(listId, added, 'photo', left ? ` · ${left} left out` : '');
      // Waits for the toast to close (see `showError`).
      if (left) showError(`${plural(left, 'photo')} left out. ${problems[0]}`);
      if (!name) setToName(added[0]!.id);
    } catch (e) {
      for (const { photo } of ready)
        for (const url of Object.values(photo!)) URL.revokeObjectURL(url);
      setText((now) => now || name);
      showError(
        `Couldn't add ${files.length === 1 ? 'that photo' : 'those photos'}: ${messageOf(e)}`,
      );
    }
  }

  /** Photos from the button, a paste or a drop. */
  function takePhotos(files: File[]) {
    if (files.length === 0) return;
    // Words already typed name a single photo.
    const name = files.length === 1 ? text.trim() : '';
    if (name) setText('');
    void addPhotos(files, name);
  }

  /**
   * A picked or dropped spreadsheet: names alone are added at once, and a file
   * with more columns opens the sheet to say what they are.
   */
  async function importFile(file: File) {
    // The reason a file can't be read mustn't wait behind an old toast.
    closeToast();
    setReading(true);
    try {
      const read = await readFile(file);
      // Anything skipped or changed is said in the sheet, before adding.
      if (
        read.kind === 'table' &&
        (needsColumns(read.table) ||
          importNotes(read.table.header, read.table.body, read.table.roles)
            .length > 0)
      ) {
        setImporting({ name: file.name, table: read.table });
        return;
      }
      const found =
        read.kind === 'plain'
          ? read.items
          : buildItems(read.table.header, read.table.body, read.table.roles);
      if (found.length === 0) showError(`No items found in ${file.name}.`);
      else void sendMany(found);
    } catch (e) {
      showError(`Couldn't read ${file.name}: ${messageOf(e)}`);
    } finally {
      setReading(false);
    }
  }

  const dragging = useFileDrop((files) => {
    const photos = files.filter(isImageFile);
    const spreadsheet = files.find(isSpreadsheetFile);
    takePhotos(photos);
    if (spreadsheet) void importFile(spreadsheet);
    else if (photos.length === 0)
      showError('Only photos and spreadsheets can be dropped here.');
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
                {s.photos && !item.photo ? (
                  <span
                    className={cn(
                      TILE[size],
                      'flex shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground',
                    )}
                  >
                    <LoaderCircle className="size-5 animate-spin" />
                  </span>
                ) : hasImage(item) ? (
                  <Thumb item={item} className={cn(TILE[size], 'shrink-0')} />
                ) : (
                  <span
                    className={cn(
                      TILE[size],
                      'shrink-0 rounded-md border border-dashed border-muted-foreground/50',
                    )}
                  />
                )}
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
              </li>
            )),
          )}
        </ul>
      )}
      <form
        onSubmit={submit}
        className={cn(
          'flex min-h-14 items-center gap-3 rounded-lg border border-dashed p-2 focus-within:border-solid focus-within:border-ring focus-within:bg-card focus-within:ring-1 focus-within:ring-ring',
          dragging && 'border-primary bg-accent',
        )}
      >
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
              ? 'Drop photos or a spreadsheet'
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
            e.currentTarget.blur();
          }}
        />
        {text.trim() !== '' && (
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
        className="h-11 self-start px-2 font-normal text-muted-foreground"
        disabled={reading}
        onClick={() => filePicker.current?.click()}
      >
        {reading ? (
          <LoaderCircle className="animate-spin" />
        ) : (
          <FileSpreadsheet />
        )}
        Import from a spreadsheet
      </Button>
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
      <input
        ref={filePicker}
        type="file"
        accept=".xlsx,.xls,.csv,.tsv,.ods,.txt"
        aria-label="Choose a spreadsheet"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importFile(file);
          e.target.value = '';
        }}
      />
      {importing && (
        <ImportSheet
          name={importing.name}
          initial={importing.table}
          onAdd={async (newItems) => addedToast(listId, await send(newItems))}
          onClose={() => setImporting(null)}
        />
      )}
    </div>
  );
}
