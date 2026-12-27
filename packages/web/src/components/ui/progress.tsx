import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';

export function Progress({
  value,
  glow = 0,
  className,
}: {
  value: number;
  /** Changing to a new non-zero number makes the bar glow once (~700ms). */
  glow?: number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <div className={cn('relative w-full', className)}>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <motion.div
          className="h-full rounded-full bg-primary"
          initial={false}
          animate={{ width: `${value * 100}%` }}
          transition={{ type: 'spring', stiffness: 200, damping: 30 }}
        />
      </div>
      {glow > 0 && !reduced && (
        <motion.div
          key={glow}
          aria-hidden
          data-testid="progress-glow"
          className="pointer-events-none absolute inset-0 rounded-full bg-primary shadow-[0_0_18px_6px_var(--primary)]"
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 1, 0], scaleY: [1, 1.8, 1] }}
          transition={{ duration: 0.75, ease: 'easeInOut' }}
        />
      )}
    </div>
  );
}
