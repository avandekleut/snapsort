import { Undo2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { closeToast, TOAST_MS, undoToast, useToast } from '@/lib/toast';

/** Ghost buttons on the inverted toast: same text colour, a faint hover. */
const ON_TOAST =
  'text-background hover:bg-background/15 hover:text-background focus-visible:ring-background/50';

/** How much of the bottom of the page a phone's keyboard is covering. */
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const read = () =>
      setInset(
        // Pinch-zoomed, the gap is not a keyboard.
        view.scale === 1
          ? Math.max(0, window.innerHeight - view.height - view.offsetTop)
          : 0,
      );
    read();
    view.addEventListener('resize', read);
    view.addEventListener('scroll', read);
    return () => {
      view.removeEventListener('resize', read);
      view.removeEventListener('scroll', read);
    };
  }, []);
  return inset;
}

/**
 * The one undo toast, inverted (dark on light pages, light on dark) so it
 * stands out from the cards behind it. It sits above the thumb area
 * (clear of the compare screen's bottom bar), slides up (opacity only with
 * reduced motion, via MotionConfig) and closes itself after a few seconds.
 */
export function ToastHost() {
  const toast = useToast();
  const keyboard = useKeyboardInset();
  const id = toast?.id;
  useEffect(() => {
    if (id === undefined) return;
    const timer = setTimeout(() => closeToast(id), TOAST_MS);
    return () => clearTimeout(timer);
  }, [id]);

  return (
    <div
      style={keyboard ? { translate: `0 -${keyboard}px` } : undefined}
      className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[100] flex justify-center px-3 pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))]"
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
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16, transition: { duration: 0.12 } }}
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
}
