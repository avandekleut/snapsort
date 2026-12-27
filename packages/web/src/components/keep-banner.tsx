import { Link } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { KEEP_BANNER_KEY, showKeepBanner } from '@/lib/keep-banner';
import { useMe } from '@/lib/me';

const wasDismissed = () => {
  try {
    return localStorage.getItem(KEEP_BANNER_KEY) !== null;
  } catch {
    return false;
  }
};

/** Home page, above the lists: tells a guest with 3+ lists they live only on this device. */
export function KeepBanner({ ownCount }: { ownCount: number }) {
  const me = useMe();
  const [dismissed, setDismissed] = useState(wasDismissed);
  if (!me.data) return null;
  if (!showKeepBanner({ hasEmail: !!me.data.email, ownCount, dismissed }))
    return null;

  function dismiss() {
    try {
      localStorage.setItem(KEEP_BANNER_KEY, '1');
    } catch {
      /* private mode: it just shows again next time */
    }
    setDismissed(true);
  }

  return (
    <div
      role="note"
      className="flex items-center gap-2 rounded-lg border bg-muted/50 py-1 pl-3 pr-1 text-xs text-muted-foreground"
    >
      <p className="flex-1">
        Your lists are only on this device.{' '}
        <Link to="/account" className="underline underline-offset-2">
          Add your email
        </Link>{' '}
        to keep them.
      </p>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Close"
        className="size-8 shrink-0 text-muted-foreground"
        onClick={dismiss}
      >
        <X />
      </Button>
    </div>
  );
}
