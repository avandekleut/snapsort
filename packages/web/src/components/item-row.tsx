import { EllipsisVertical, ImagePlus, LoaderCircle } from 'lucide-react';
import { CopiesPill } from '@/components/copies-pill';
import { ItemNameField } from '@/components/item-name-field';
import { GripCue, rowClass, useSortableRow } from '@/components/sortable-row';
import { hasImage, Thumb } from '@/components/thumb';
import { Button } from '@/components/ui/button';
import { detailsSummary } from '@/lib/details';
import type { Item } from '@/lib/lists';
import { isUnnamed } from '@/lib/photos';
import type { RowSize } from '@/lib/row-size';
import { cn } from '@/lib/utils';

/** The picture's square, the same for every row at one size. */
export const TILE: Record<RowSize, string> = {
  compact: 'size-10',
  large: 'size-24',
};

/**
 * One item on the Items tab. The picture opens full size (or, without one,
 * picks one), the name is a field and ⋮ has the rest. The row itself does
 * nothing on a tap; holding it drags it.
 */
export function ItemRow({
  item,
  size,
  attaching,
  onView,
  onPickPhoto,
  onName,
  onMenu,
}: {
  item: Item;
  size: RowSize;
  /** A picture on its way: its preview, or null before there is one. */
  attaching: string | null | undefined;
  onView: () => void;
  onPickPhoto: () => void;
  onName: (label: string) => void;
  onMenu: () => void;
}) {
  const { isDragging, rowProps } = useSortableRow(item.id);
  const details = detailsSummary(item.details);
  return (
    <li
      {...rowProps}
      data-item={item.id}
      aria-label={item.label}
      className={cn(
        'group flex w-full items-center gap-3 rounded-lg border bg-card p-2',
        rowClass(true, isDragging),
      )}
    >
      <Tile
        item={item}
        size={size}
        attaching={attaching}
        onView={onView}
        onPickPhoto={onPickPhoto}
      />
      <div className="min-w-0 flex-1">
        <ItemNameField
          id={item.id}
          label={item.label}
          unnamed={isUnnamed(item)}
          onName={onName}
          // A large row can be dragged by the space above and below, and a
          // compact row with copies by its pill.
          dragRoom={size === 'compact' && (item.copies ?? 1) <= 1}
          className={
            !details
              ? size === 'large'
                ? 'min-h-10'
                : 'h-10'
              : size === 'compact'
                ? // "Add a name" stays beside "Item N"; a two-line name
                  // makes the row taller.
                  'min-h-6 flex-nowrap'
                : 'min-h-6'
          }
        />
        {details && (
          <span className="block truncate text-xs leading-4 text-muted-foreground">
            {details}
          </span>
        )}
        {/* Beside a large picture the copies go under, leaving the name the width. */}
        {size === 'large' && (item.copies ?? 1) > 1 && (
          <span className="mt-1 flex">
            <CopiesPill copies={item.copies} />
          </span>
        )}
      </div>
      {size === 'compact' && <CopiesPill copies={item.copies} />}
      <GripCue />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Options for ${item.label}`}
        aria-haspopup="dialog"
        className="-mr-1 shrink-0 text-muted-foreground [&_svg]:size-5"
        onClick={onMenu}
      >
        <EllipsisVertical />
      </Button>
    </li>
  );
}

function Tile({
  item,
  size,
  attaching,
  onView,
  onPickPhoto,
}: {
  item: Item;
  size: RowSize;
  attaching: string | null | undefined;
  onView: () => void;
  onPickPhoto: () => void;
}) {
  const box = cn(TILE[size], 'shrink-0 rounded-md');
  if (attaching !== undefined)
    return (
      <span
        role="status"
        aria-label={`Adding a picture to ${item.label}`}
        className={cn(
          box,
          'relative flex items-center justify-center overflow-hidden bg-muted',
        )}
      >
        {attaching && (
          <img
            src={attaching}
            alt=""
            className="absolute inset-0 size-full object-cover opacity-50"
          />
        )}
        <LoaderCircle className="relative size-5 animate-spin" />
      </span>
    );
  if (!hasImage(item))
    return (
      <button
        type="button"
        aria-label={`Add photo to ${item.label}`}
        onClick={onPickPhoto}
        className={cn(
          box,
          'flex cursor-pointer items-center justify-center border border-dashed border-muted-foreground/50 text-muted-foreground hover:bg-muted hover:text-foreground',
        )}
      >
        <ImagePlus className={size === 'large' ? 'size-7' : 'size-4'} />
      </button>
    );
  return (
    <button
      type="button"
      aria-label={`View photo of ${item.label}`}
      onClick={onView}
      className={cn(box, 'cursor-zoom-in')}
    >
      <Thumb item={item} className={TILE[size]} />
    </button>
  );
}
