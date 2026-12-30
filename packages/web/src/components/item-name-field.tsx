import { Pencil } from 'lucide-react';
import { useRef, type KeyboardEvent } from 'react';
import { LIMITS } from 'shared';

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
 * The name of a photo that hasn't one yet: its "Item N" in muted text with a
 * dashed underline and a pencil, which is a field. Enter saves and moves to the
 * next such row, leaving saves, Escape gives up, and empty keeps "Item N".
 */
export function ItemNameField({
  id,
  label,
  onName,
}: {
  id: string;
  label: string;
  onName: (name: string) => void;
}) {
  const stopWatching = useRef<() => void>(undefined);

  function keyDown(e: KeyboardEvent<HTMLInputElement>) {
    const field = e.currentTarget;
    // Return while composing (Japanese, Chinese…) picks the word.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      const all = [
        ...document.querySelectorAll<HTMLInputElement>('[data-name-field]'),
      ];
      const next = all[all.indexOf(field) + 1];
      // Within the key press, so a phone's keyboard stays up.
      if (next) next.focus({ preventScroll: true });
      else field.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      field.value = '';
      field.blur();
    }
  }

  return (
    <span
      // A near miss shouldn't open the editor.
      onClick={(e) => e.stopPropagation()}
      className="flex h-11 w-48 max-w-full cursor-text items-center"
    >
      <label className="flex w-full cursor-text items-center gap-2 border-b border-dashed border-muted-foreground/60 pb-0.5 focus-within:border-solid focus-within:border-ring">
        <input
          data-name-field={id}
          aria-label={`Name ${label}`}
          placeholder={label}
          autoComplete="off"
          enterKeyHint="next"
          maxLength={LIMITS.itemLabel}
          className="h-8 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
          onKeyDown={keyDown}
          onFocus={(e) => {
            const field = e.currentTarget;
            const watch = () => keepVisible(field);
            watch();
            // Again once the keyboard has come up.
            window.visualViewport?.addEventListener('resize', watch);
            stopWatching.current = () =>
              window.visualViewport?.removeEventListener('resize', watch);
          }}
          onBlur={(e) => {
            stopWatching.current?.();
            const name = e.currentTarget.value.trim();
            e.currentTarget.value = '';
            if (name && name !== label) onName(name);
          }}
        />
        <Pencil
          aria-hidden
          className="size-3.5 shrink-0 text-muted-foreground"
        />
      </label>
    </span>
  );
}
