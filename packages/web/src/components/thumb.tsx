import { useState } from 'react';
import { useStoredImage, type ImageSize } from '@/lib/images';
import type { NewItem } from '@/lib/lists';
import { cn } from '@/lib/utils';

export const hasImage = (item: NewItem) => Boolean(item.imageKey || item.image);

/** Pictures wider than 2.2:1 or taller than 1:2.2 are cropped to those limits. */
const MIN_RATIO = 1 / 2.2;
const MAX_RATIO = 2.2;

/**
 * An item's whole image, fitted inside the space it is given (the parent must
 * have a size). It sits on a blurred, dimmed copy of itself. Very wide or tall
 * pictures are cropped to the aspect-ratio limits so they never become thin
 * strips. Falls back to the item's first letter like `Thumb`.
 */
export function FittedImage({
  item,
  size = 'full',
  className,
}: {
  item: NewItem;
  size?: ImageSize;
  className?: string;
}) {
  const stored = useStoredImage(item.imageKey, size);
  // The blurred backdrop only needs a small copy of an uploaded image.
  const storedSmall = useStoredImage(item.imageKey, 'thumb');
  const [broken, setBroken] = useState<string | null>(null);
  const [ratio, setRatio] = useState(4 / 3);
  const src = item.imageKey ? stored : item.image;

  if (!src || broken === src) return (
      <Thumb
        item={item}
        className={cn('size-auto rounded-none', className)}
      />
    );
  const box = Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio));
  return (
    <div
      className={cn(
        'relative flex items-center justify-center overflow-hidden bg-muted [container-type:size]',
        className,
      )}
    >
      <img
        src={item.imageKey ? (storedSmall ?? src) : src}
        alt=""
        aria-hidden
        draggable={false}
        decoding="async"
        className="absolute inset-0 size-full scale-125 object-cover opacity-50 blur-2xl dark:opacity-30"
      />
      <img
        src={src}
        alt=""
        draggable={false}
        decoding="async"
        onLoad={(e) => {
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
          if (w && h) setRatio(w / h);
        }}
        onError={() => setBroken(src)}
        style={{
          aspectRatio: box,
          width: `min(100cqw, calc(100cqh * ${box}))`,
        }}
        className="relative object-cover"
      />
    </div>
  );
}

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
