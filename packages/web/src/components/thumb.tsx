import { useState } from 'react';
import { useStoredImage, type ImageSize } from '@/lib/images';
import type { NewItem } from '@/lib/lists';
import { cn } from '@/lib/utils';

export const hasImage = (item: NewItem) => Boolean(item.imageKey || item.image);

/**
 * An item's image: an uploaded one, else a linked one, else the item's first
 * letter.
 */
export function Thumb({
  item,
  size = 'thumb',
  className,
}: {
  item: NewItem;
  size?: ImageSize;
  className?: string;
}) {
  const stored = useStoredImage(item.imageKey, size);
  const [broken, setBroken] = useState<string | null>(null);
  const src = item.imageKey ? stored : item.image;
  const base = 'size-8 shrink-0 rounded-md bg-muted';

  if (src && broken !== src) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        draggable={false}
        onError={() => setBroken(src)}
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
      {item.imageKey && !stored ? null : item.label.slice(0, 1).toUpperCase()}
    </div>
  );
}
