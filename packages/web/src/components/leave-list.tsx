import { useNavigate } from '@tanstack/react-router';
import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { messageOf } from '@/lib/api';
import { leaveList, type List } from '@/lib/lists';
import { useMe } from '@/lib/me';
import { showNote } from '@/lib/toast';
import { cn } from '@/lib/utils';

/**
 * "Leave this list" with a confirm. Leaving deletes the person's ranking of it;
 * an invite link still lets them back in (they start over).
 */
export function LeaveListButton({
  list,
  variant = 'button',
  onDone,
  className,
}: {
  list: List;
  /** A full-width button (the settings), or a quiet text link (the Ranking tab). */
  variant?: 'button' | 'link';
  onDone?: () => void;
  className?: string;
}) {
  const navigate = useNavigate();
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    setBusy(true);
    setError(null);
    try {
      await leaveList(list.id);
      setOpen(false);
      onDone?.();
      await navigate({ to: '/' });
      showNote(`You left ${list.name}`);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  // Only someone invited to rank it (not its owner) can leave.
  if (!me.data || me.data.id === list.ownerId) return null;

  return (
    <>
      {variant === 'button' ? (
        <Button
          variant="outline"
          className={cn('w-full', className)}
          onClick={() => setOpen(true)}
        >
          <LogOut /> Leave this list
        </Button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cn(
            'flex cursor-pointer items-center gap-1.5 self-center py-2 text-sm text-muted-foreground hover:text-foreground',
            className,
          )}
        >
          <LogOut className="size-3.5" /> Leave this list
        </button>
      )}
      <ConfirmDialog
        open={open}
        title={`Leave ${list.name}?`}
        confirmLabel="Leave"
        busy={busy}
        error={error}
        onConfirm={() => void leave()}
        onClose={() => setOpen(false)}
      >
        <p>Your ranking of this list is deleted. This can’t be undone.</p>
        <p className="text-muted-foreground">
          You can join again later through an invite link, and start over.
        </p>
      </ConfirmDialog>
    </>
  );
}
