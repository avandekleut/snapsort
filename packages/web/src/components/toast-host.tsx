import { Undo2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { closeToast, TOAST_MS, undoToast, useToast } from '@/lib/toast';

/**
 * The one undo toast, mounted once at the root. It sits above the thumb area
 * (clear of the compare screen's bottom bar), slides up (opacity only with
 * reduced motion, via MotionConfig) and closes itself after a few seconds.
 */
export function ToastHost() {
  const toast = useToast();
  const id = toast?.id;
  useEffect(() => {
    if (id === undefined) return;
    const timer = setTimeout(() => closeToast(id), TOAST_MS);
    return () => clearTimeout(timer);
  }, [id]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[100] flex justify-center px-3 pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))]">
      <AnimatePresence mode="popLayout">
        {toast && (
          <motion.div
            key={toast.id}
            role="status"
            data-toast
            className="pointer-events-auto flex w-full max-w-md items-center gap-1 rounded-lg border bg-card p-2 pl-4 text-sm shadow-lg"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16, transition: { duration: 0.12 } }}
            transition={{ duration: 0.18, ease: [0.2, 0.7, 0.2, 1] }}
          >
            <span className="min-w-0 flex-1 truncate">{toast.message}</span>
            <Button variant="ghost" size="sm" onClick={undoToast}>
              <Undo2 /> Undo
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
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
