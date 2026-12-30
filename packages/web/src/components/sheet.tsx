import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';

/** A bottom sheet over the page: the same shape on phones and desktop. Escape and the backdrop close it. */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <>
      <div className="fixed inset-0 z-[60] bg-black/40" onClick={onClose} />
      <section
        role="dialog"
        aria-label={title}
        className="fixed inset-x-0 bottom-0 z-[70] mx-auto flex max-h-[90dvh] max-w-xl flex-col gap-3 overflow-y-auto rounded-t-2xl border-t bg-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="min-w-0 truncate text-lg font-semibold tracking-tight">
            {title}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            className="-mr-2 size-11 shrink-0"
            onClick={onClose}
            aria-label="Close"
          >
            <X />
          </Button>
        </div>
        {children}
      </section>
    </>,
    document.body,
  );
}

export interface SheetAction {
  label: string;
  icon: ReactNode;
  destructive?: boolean;
  onPick: () => void;
}

/** A short list of things to do with one row: the row's "more" menu. */
export function ActionSheet({
  title,
  actions,
  onClose,
}: {
  title: string;
  actions: SheetAction[];
  onClose: () => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  // For the keyboard: into the menu, and back to where it was opened from.
  useEffect(() => {
    const from = document.activeElement;
    list.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => {
      if (from instanceof HTMLElement && from.isConnected) from.focus();
    };
  }, []);
  return (
    <Sheet title={title} onClose={onClose}>
      <ul ref={list} className="flex flex-col pb-1">
        {actions.map((a) => (
          <li key={a.label}>
            <Button
              variant={a.destructive ? 'destructive' : 'ghost'}
              className="h-12 w-full justify-start px-3 text-base"
              onClick={() => {
                onClose();
                a.onPick();
              }}
            >
              {a.icon} {a.label}
            </Button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
