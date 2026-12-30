import { Undo2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { useMediaQuery } from '@/lib/use-media-query';
import { cn } from '@/lib/utils';
import {
  closeToast,
  setToastSlot,
  TOAST_MS,
  undoToast,
  useToast,
  useToastSlot,
} from '@/lib/toast';

/** Ghost buttons on the inverted toast: same text colour, a faint hover. */
const ON_TOAST =
  'text-background hover:bg-background/15 hover:text-background focus-visible:ring-background/50';

/** Where there is a mouse and room for it, the toast sits at the bottom. */
const DESKTOP = '(min-width: 40rem) and (pointer: fine)';

/**
 * How far the visible part of the page starts below the top of the layout
 * page. An iPhone pans it like this while the keyboard is up, which would
 * leave something fixed to the top out of sight.
 */
function useViewportTop(): number {
  const [top, setTop] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    // Pinch-zoomed, the offset is the person looking around.
    const read = () => setTop(view.scale === 1 ? view.offsetTop : 0);
    read();
    view.addEventListener('resize', read);
    view.addEventListener('scroll', read);
    return () => {
      view.removeEventListener('resize', read);
      view.removeEventListener('scroll', read);
    };
  }, []);
  return top;
}

/**
 * The one undo toast, inverted (dark on light pages, light on dark) so it
 * stands out from the cards behind it. On phones and touch screens it drops in
 * just under the header, out of the way of the thumbs and the keyboard; on a
 * desktop it slides up near the bottom. On a phone, a screen of cards takes it
 * into its own layout above its bottom bar (`ToastSlot`), where it covers
 * nothing. Opacity only with reduced motion (via MotionConfig). It closes
 * itself after a few seconds.
 */
export function ToastHost() {
  const toast = useToast();
  const desktop = useMediaQuery(DESKTOP);
  const viewportTop = useViewportTop();
  const screenSlot = useToastSlot();
  const slot = desktop ? null : screenSlot;
  /** Where it comes from and leaves to: its own edge of the screen. */
  const away = desktop || slot ? 16 : -16;
  const id = toast?.id;
  useEffect(() => {
    if (id === undefined) return;
    const timer = setTimeout(() => closeToast(id), TOAST_MS);
    return () => clearTimeout(timer);
  }, [id]);

  const host = (
    <div
      style={
        !desktop && !slot && viewportTop
          ? { translate: `0 ${viewportTop}px` }
          : undefined
      }
      className={cn(
        'pointer-events-none flex justify-center px-3',
        // In a screen's slot it is part of the layout (over its own sheets).
        slot
          ? cn('relative z-[55]', toast && 'py-1.5')
          : 'fixed inset-x-0 z-[100] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))]',
        !slot &&
          (desktop
            ? 'bottom-[calc(5rem+env(safe-area-inset-bottom))]'
            : 'top-[calc(3.5rem+env(safe-area-inset-top))]'),
      )}
    >
      <AnimatePresence mode="popLayout">
        {toast && (
          <motion.div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            data-toast
            className={cn(
              'pointer-events-auto flex w-full max-w-md items-center gap-1 rounded-lg bg-foreground p-2 pl-4 text-sm text-background shadow-lg',
              toast.tone === 'error' && 'ring-2 ring-destructive',
            )}
            initial={{ opacity: 0, y: away }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: away, transition: { duration: 0.12 } }}
            transition={{ duration: 0.18, ease: [0.2, 0.7, 0.2, 1] }}
          >
            <span
              className={cn(
                'min-w-0 flex-1',
                toast.tone === 'error' ? 'py-1' : 'truncate',
              )}
            >
              {toast.message}
            </span>
            {toast.undo && (
              <Button
                variant="ghost"
                size="sm"
                className={ON_TOAST}
                onClick={undoToast}
              >
                <Undo2 /> Undo
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className={`size-8 ${ON_TOAST}`}
              aria-label="Dismiss"
              onClick={() => closeToast(toast.id)}
            >
              <X />
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
  return slot ? createPortal(host, slot) : host;
}

/** Put just above a screen's bottom bar: on phones the toast appears here. */
export function ToastSlot() {
  return <div ref={setToastSlot} data-toast-slot className="shrink-0" />;
}
