import { useBlocker } from '@tanstack/react-router';
import { ChevronLeft, ImageOff, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LIMITS } from 'shared';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { messageOf } from '@/lib/api';
import { prepareImage, previewUrls, type PreparedImage } from '@/lib/images';
import type { NewItem } from '@/lib/lists';
import { photoLabels } from '@/lib/photos';
import { useMediaQuery } from '@/lib/use-media-query';

/** The part of the screen the phone's keyboard leaves visible. */
function useVisibleArea() {
  const [area, setArea] = useState<{ top: number; height: number }>();
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const read = () =>
      setArea({ top: view.offsetTop, height: view.height * view.scale });
    read();
    view.addEventListener('resize', read);
    view.addEventListener('scroll', read);
    return () => {
      view.removeEventListener('resize', read);
      view.removeEventListener('scroll', read);
    };
  }, []);
  return area;
}

/**
 * Name several photos, one at a time, before they become items. Return saves
 * the name and shows the next; nothing is added until the end, and closing
 * adds nothing. Full screen on phones, a centred window on wider screens.
 */
export function NamePhotos({
  files,
  onDone,
  onCancel,
}: {
  files: File[];
  /** `problems` says why, for each file that couldn't be read and was left out. */
  onDone: (items: NewItem[], problems: string[]) => void;
  onCancel: () => void;
}) {
  const count = files.length;
  const [index, setIndex] = useState(0);
  const [names, setNames] = useState(() => files.map(() => ''));
  const [urls, setUrls] = useState<string[]>([]);
  /** Why each file that couldn't be read couldn't be. */
  const [unreadable, setUnreadable] = useState<ReadonlyMap<number, string>>(
    new Map(),
  );
  const [finishing, setFinishing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  /** Each file resized, or why it couldn't be. */
  const jobs = useRef<Promise<PreparedImage | string | null>[]>([]);
  const closed = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const area = useVisibleArea();
  const wide = useMediaQuery('(min-width: 640px)');
  const last = index === count - 1;
  const readable = count - unreadable.size;

  // Resize in the background, one at a time, while the names are typed.
  useEffect(() => {
    let alive = true;
    const shown = files.map((file) => URL.createObjectURL(file));
    setUrls(shown);
    let before: Promise<unknown> = Promise.resolve();
    jobs.current = files.map((file, i) => {
      const job = before.then(async () => {
        if (!alive) return null;
        try {
          return await prepareImage(file);
        } catch (error) {
          const why = messageOf(error);
          if (alive) setUnreadable((all) => new Map(all).set(i, why));
          return why;
        }
      });
      before = job;
      return job;
    });
    return () => {
      alive = false;
      for (const url of shown) URL.revokeObjectURL(url);
    };
  }, [files]);

  useEffect(() => {
    dialog.current?.showModal();
    // iPhones only raise the keyboard here if the browser still counts this
    // as part of the tap that chose the photos; otherwise a tap does it.
    field.current?.focus();
  }, []);

  function cancel() {
    closed.current = true;
    onCancel();
  }

  /** Close, unless that would throw away names: then ask first. */
  function close() {
    if (names.some((name) => name.trim())) setDiscarding(true);
    else cancel();
  }

  // The browser's Back closes this rather than leaving the page.
  useBlocker({
    shouldBlockFn: () => {
      close();
      return true;
    },
  });

  async function finish(finalNames: string[]) {
    if (finishing) return;
    setFinishing(true);
    const prepared = await Promise.all(jobs.current);
    if (closed.current) return;
    const labels = photoLabels(finalNames);
    const items = prepared.flatMap((upload, i) =>
      upload && typeof upload !== 'string'
        ? [{ label: labels[i]!, upload, photo: previewUrls(upload) }]
        : [],
    );
    onDone(
      items,
      prepared.filter((result) => typeof result === 'string'),
    );
  }

  function go(to: number) {
    setIndex(to);
    field.current?.focus();
  }

  function next(e: FormEvent) {
    e.preventDefault();
    if (last) void finish(names);
    else go(index + 1);
  }

  function skip() {
    const without = names.map((name, i) => (i === index ? '' : name));
    setNames(without);
    if (last) void finish(without);
    else go(index + 1);
  }

  // Buttons must not take focus, or the phone's keyboard closes.
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();

  return (
    <dialog
      ref={dialog}
      aria-label="Name your photos"
      onCancel={(e) => {
        if (e.target !== dialog.current) return;
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || discarding) return;
        e.preventDefault();
        close();
      }}
      style={!wide && area ? { top: area.top, height: area.height } : undefined}
      className="fixed inset-x-0 top-0 bottom-auto m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-card text-foreground backdrop:bg-black/60 sm:inset-0 sm:m-auto sm:h-[min(44rem,calc(100dvh-3rem))] sm:w-[min(36rem,calc(100vw-3rem))] sm:rounded-2xl sm:border sm:shadow-xl"
    >
      <div className="flex h-full flex-col">
        <header className="grid grid-cols-[1fr_auto_1fr] items-center px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
          <Button
            variant="ghost"
            size="icon"
            className="size-11 justify-self-start"
            aria-label="Cancel"
            onPointerDown={keepFocus}
            onClick={close}
          >
            <X />
          </Button>
          <h2 aria-live="polite" className="font-semibold tabular-nums">
            {index + 1} of {count}
          </h2>
          <Button
            variant="ghost"
            className="h-11 justify-self-end text-base text-primary"
            disabled={finishing}
            onPointerDown={keepFocus}
            onClick={() => void finish(names)}
          >
            Done
          </Button>
        </header>
        <div className="flex min-h-0 flex-1 items-center justify-center bg-muted">
          {unreadable.has(index) ? (
            <p className="flex flex-col items-center gap-2 p-4 text-center text-sm text-muted-foreground">
              <ImageOff className="size-8" />
              <span>{unreadable.get(index)}</span>
              <span>It won't be added.</span>
            </p>
          ) : (
            urls[index] && (
              <img
                key={urls[index]}
                src={urls[index]}
                alt={`Photo ${index + 1}`}
                className="size-full object-contain"
              />
            )
          )}
        </div>
        <form
          onSubmit={next}
          className="flex flex-col gap-2 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <input
            ref={field}
            aria-label={`Name of photo ${index + 1}`}
            autoComplete="off"
            enterKeyHint={last ? 'done' : 'next'}
            maxLength={LIMITS.itemLabel}
            placeholder="Name this photo"
            value={names[index]}
            onChange={(e) =>
              setNames((all) =>
                all.map((name, i) => (i === index ? e.target.value : name)),
              )
            }
            onKeyDown={(e) => {
              // Return while composing (Japanese, Chinese…) picks the word.
              if (e.key === 'Enter' && e.nativeEvent.isComposing)
                e.preventDefault();
            }}
            className="h-12 w-full rounded-lg border bg-background px-3 text-base outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-1 focus:ring-ring"
          />
          <div className="flex items-center gap-2">
            {index > 0 && (
              <Button
                type="button"
                variant="ghost"
                className="h-11 pl-2 text-muted-foreground"
                onPointerDown={keepFocus}
                onClick={() => go(index - 1)}
              >
                <ChevronLeft /> Back
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              className="ml-auto h-11 text-muted-foreground"
              disabled={finishing}
              onPointerDown={keepFocus}
              onClick={skip}
            >
              Skip
            </Button>
            <Button
              type="submit"
              className="h-11 min-w-24"
              disabled={finishing}
              onPointerDown={keepFocus}
            >
              {finishing
                ? 'Adding…'
                : last
                  ? `Add ${readable} photo${readable === 1 ? '' : 's'}`
                  : 'Next'}
            </Button>
          </div>
        </form>
      </div>
      <ConfirmDialog
        open={discarding}
        title="Discard these photos?"
        confirmLabel="Discard"
        onConfirm={cancel}
        onClose={() => setDiscarding(false)}
      >
        <p>None of them will be added, and the names you typed are lost.</p>
      </ConfirmDialog>
    </dialog>
  );
}
