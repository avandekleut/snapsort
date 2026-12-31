import { Pencil } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import { LIMITS } from 'shared';
import { cn } from '@/lib/utils';

/** Scroll the row into the part of the screen the keyboard leaves visible. */
function keepVisible(field: HTMLElement) {
  const view = window.visualViewport;
  const top = view?.offsetTop ?? 0;
  const height = view?.height ?? window.innerHeight;
  const row = (field.closest('li') ?? field).getBoundingClientRect();
  // Room below for the undo toast.
  if (row.top < top + 64 || row.bottom > top + height - 140)
    window.scrollBy({ top: row.top - (top + height / 3), behavior: 'instant' });
}

/**
 * An item's name, editable where it stands. A small grey pencil after it says
 * it can be tapped; a photo's "Item N" is muted, with "Add a name" instead.
 * Both are part of the field's label, so tapping them starts editing too.
 * Enter or leaving saves, Escape gives up, and an empty field keeps the old
 * name. On an unnamed row Enter moves to the next unnamed one.
 */
export function ItemNameField({
  id,
  label,
  unnamed,
  onName,
  wrap = false,
  dragRoom = true,
  className,
}: {
  id: string;
  label: string;
  unnamed: boolean;
  onName: (name: string) => void;
  /** Show a long name on two lines while it isn't being typed in. */
  wrap?: boolean;
  /** Keep room to the right, to drag the row by. */
  dragRoom?: boolean;
  className?: string;
}) {
  /** What is being typed; null until something is. */
  const [draft, setDraft] = useState<string | null>(null);
  const gaveUp = useRef(false);
  const stopWatching = useRef<() => void>(undefined);
  const value = draft ?? (unnamed ? '' : label);
  // An input can't wrap: the copy of the text below shows instead of it.
  const wraps = wrap && !unnamed;

  function keyDown(e: KeyboardEvent<HTMLInputElement>) {
    const field = e.currentTarget;
    // Return while composing (Japanese, Chinese…) picks the word.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      const all = [
        ...document.querySelectorAll<HTMLInputElement>('[data-unnamed]'),
      ];
      const at = all.indexOf(field);
      const next = at < 0 ? undefined : all[at + 1];
      // Within the key press, so a phone's keyboard stays up.
      if (next) next.focus({ preventScroll: true });
      else field.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      gaveUp.current = true;
      field.blur();
    }
  }

  return (
    // The room on the right is left to the row, to drag it by.
    <span className={cn('flex min-w-0', dragRoom && 'pr-8 focus-within:pr-0')}>
      <label
        className={cn(
          'group/name flex max-w-full cursor-text items-center gap-1.5 border-b border-transparent focus-within:flex-1 focus-within:border-ring [@media(hover:hover)]:not-focus-within:hover:border-border',
          // Too narrow for both, the hint goes under "Item N".
          unnamed && 'flex-wrap content-center',
          className,
        )}
      >
        {/* A copy of the text gives the field its width, and, where the name
            wraps, is what shows until the field takes the cursor. */}
        <span
          className={cn(
            'grid min-w-0 grid-cols-1 items-center',
            // "Item N" stays whole: the hint wraps rather than squeeze it.
            unnamed ? 'flex-auto' : 'flex-1',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'col-start-1 row-start-1 text-base',
              wraps
                ? 'line-clamp-2 leading-5 [overflow-wrap:anywhere] group-focus-within/name:invisible group-focus-within/name:h-0'
                : 'invisible h-0 overflow-hidden whitespace-pre',
            )}
          >
            {value || label}
          </span>
          <input
            data-name-field={id}
            data-unnamed={unnamed || undefined}
            aria-label={`Name ${label}`}
            placeholder={label}
            value={value}
            size={1}
            autoComplete="off"
            enterKeyHint={unnamed ? 'next' : 'done'}
            maxLength={LIMITS.itemLabel}
            className={cn(
              'col-start-1 row-start-1 w-full min-w-0 truncate bg-transparent text-base outline-none placeholder:text-muted-foreground',
              wraps && 'h-full opacity-0 focus:opacity-100',
            )}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={keyDown}
            onFocus={(e) => {
              // A jump under a mouse click would only annoy.
              if (!unnamed && !matchMedia('(pointer: coarse)').matches) return;
              const field = e.currentTarget;
              const watch = () => keepVisible(field);
              watch();
              // Again once the keyboard has come up.
              window.visualViewport?.addEventListener('resize', watch);
              stopWatching.current = () =>
                window.visualViewport?.removeEventListener('resize', watch);
            }}
            onBlur={() => {
              stopWatching.current?.();
              const name = gaveUp.current ? '' : (draft ?? '').trim();
              gaveUp.current = false;
              setDraft(null);
              if (name && name !== label) onName(name);
            }}
          />
        </span>
        {/* The hint goes while typing, which leaves the field the whole row. */}
        {unnamed ? (
          <span className="shrink-0 text-sm leading-4 whitespace-nowrap text-primary group-focus-within/name:hidden">
            Add a name
          </span>
        ) : (
          <Pencil
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground/70 group-focus-within/name:hidden"
          />
        )}
      </label>
    </span>
  );
}
