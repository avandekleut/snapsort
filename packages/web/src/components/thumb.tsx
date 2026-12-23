import { useState } from 'react';
import type { NewItem } from '@/lib/lists';
import { cn } from '@/lib/utils';

/** A small square image, or the item's first letter when there is none. */
export function Thumb({
  item,
  className,
}: {
  item: NewItem;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const base = 'size-8 shrink-0 rounded-md bg-muted';
  if (item.image && !broken) {
    return (
      <img
        src={item.image}
        alt=""
        loading="lazy"
        onError={() => setBroken(true)}
        className={cn(base, 'object-cover', className)}
      />
    );
  }
  return (
    <div
      className={cn(
        base,
        'flex items-center justify-center text-xs font-medium text-muted-foreground',
        className,
      )}
    >
      {item.label.slice(0, 1).toUpperCase()}
    </div>
  );
}
