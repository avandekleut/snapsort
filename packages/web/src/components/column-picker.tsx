import { CopiesPill } from '@/components/copies-pill';
import { detailsSummary } from '@/lib/details';
import { buildItems, setRole, type Role, type Table } from '@/lib/import';
import type { NewItem } from '@/lib/lists';
import { cn } from '@/lib/utils';

const ROLES: { value: Role; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'copies', label: 'Copies' },
  { value: 'picture', label: 'Picture' },
  { value: 'detail', label: 'Detail' },
  { value: 'skip', label: 'Skip' },
];

/** The first item as it will look in the list. */
function Sample({ item }: { item: NewItem }) {
  return (
    <div className="flex min-h-12 items-center gap-3 rounded-lg border bg-card p-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate">{item.label}</span>
        {item.details && (
          <span className="block truncate text-xs text-muted-foreground">
            {detailsSummary(item.details)}
          </span>
        )}
      </span>
      <CopiesPill copies={item.copies} />
    </div>
  );
}

/**
 * What each column of a spreadsheet is for, prefilled from the guesses. Name,
 * Copies and Picture are held by one column each; picking one for a column
 * makes its previous holder a Detail.
 */
export function ColumnPicker({
  table,
  count,
  onChange,
}: {
  table: Table;
  /** Items the roles make. */
  count: number;
  onChange: (roles: Role[]) => void;
}) {
  const hasName = table.roles.includes('name');
  const first = buildItems(table.header, table.body, table.roles)[0];
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <p className="text-sm text-muted-foreground">What is each column for?</p>
      <ul
        className={cn(
          'flex flex-col divide-y',
          table.header.length > 8 && 'max-h-72 overflow-y-auto',
        )}
      >
        {table.roles.map((role, column) => (
          <li
            key={column}
            className="flex items-center justify-between gap-3 py-1.5"
          >
            <span className="min-w-0 text-sm break-words">
              {table.header[column] || `Column ${column + 1}`}
            </span>
            <select
              aria-label={`Role of ${table.header[column] || `column ${column + 1}`}`}
              value={role}
              onChange={(e) =>
                onChange(setRole(table.roles, column, e.target.value as Role))
              }
              className={cn(
                'h-10 w-28 shrink-0 rounded-md border bg-card px-2 text-base sm:text-sm',
                role === 'skip' && 'text-muted-foreground',
              )}
            >
              {ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {hasName ? (
        first && <Sample item={first} />
      ) : (
        <p className="text-sm text-destructive">
          Pick a Name column to add these items.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {count} item{count === 1 ? '' : 's'}
      </p>
    </div>
  );
}
