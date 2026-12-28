import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

/**
 * A modal for something that can't be undone (so no undo toast fits): says
 * what will happen, with Cancel and one destructive button. Uses the browser's
 * own `<dialog>`: focus stays inside, Escape and the backdrop close it.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  busy = false,
  neutral = false,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  /** For a step that isn't a loss (like running again): a normal button. */
  neutral?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) onClose();
      }}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl border bg-card p-5 text-foreground shadow-xl backdrop:bg-black/40"
    >
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <div className="flex flex-col gap-2 text-sm">{children}</div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-1 flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose} autoFocus>
            Cancel
          </Button>
          <Button
            className={
              neutral
                ? undefined
                : 'bg-destructive text-white hover:bg-destructive/90'
            }
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
