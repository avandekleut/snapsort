import { X } from 'lucide-react';
import { useState } from 'react';
import { SignInForm } from '@/components/sign-in-form';
import { Button } from '@/components/ui/button';
import { useMe } from '@/lib/me';

/** One key for the whole browser: once dealt with, it never comes back. */
const KEY = 'snapsort.keep-lists-dismissed';

const wasDismissed = () => {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
};

/**
 * Below a guest's finished results: a quiet nudge to add an email so the
 * lists work on any device. Dismissable, and never shown again after that.
 */
export function KeepListsCard() {
  const me = useMe();
  const [hidden, setHidden] = useState(wasDismissed);
  if (hidden || !me.data || me.data.email) return null;

  function dismiss() {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* private mode: it just shows again next time */
    }
    setHidden(true);
  }

  return (
    <section
      aria-label="Keep your lists"
      className="relative rounded-lg border bg-card p-4"
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label="Close"
        className="absolute right-1 top-1 size-9 text-muted-foreground"
        onClick={dismiss}
      >
        <X />
      </Button>
      <div className="pr-8">
        <SignInForm
          heading="Keep your lists"
          subline="Add your email to use them on any device."
          sendLabel="Email me a link and a code"
        />
      </div>
    </section>
  );
}
