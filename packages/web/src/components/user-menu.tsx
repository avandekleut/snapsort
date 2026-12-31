import { Link } from '@tanstack/react-router';
import { CircleUser } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { signOut, useMe } from '@/lib/me';
import { SOURCE_URL } from '@/lib/source-url';

/**
 * Top right of the header: "Sign in" when signed out; a user icon when
 * signed in, opening a small menu with the address, Account, Privacy and
 * Sign out.
 */
export function UserMenu() {
  const me = useMe();
  const email = me.data?.email;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  if (!email)
    return (
      <Link
        to="/account"
        className="ml-auto inline-flex h-11 items-center px-2 text-sm text-muted-foreground hover:text-foreground"
      >
        Sign in
      </Link>
    );

  const item =
    'flex h-11 w-full items-center px-3 text-left text-sm hover:bg-muted';
  return (
    <div ref={box} className="relative ml-auto">
      <button
        type="button"
        aria-label="Your account"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
        className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <CircleUser className="size-5" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-12 right-0 z-50 w-60 overflow-hidden rounded-lg border bg-card py-1 shadow-lg"
        >
          <div className="flex flex-col px-3 py-2">
            {me.data?.name && (
              <span className="truncate text-sm font-medium">
                {me.data.name}
              </span>
            )}
            <span className="truncate text-xs text-muted-foreground">
              {email}
            </span>
          </div>
          <Link
            to="/account"
            role="menuitem"
            className={item}
            onClick={() => setOpen(false)}
          >
            Account
          </Link>
          <Link
            to="/privacy"
            role="menuitem"
            className={item}
            onClick={() => setOpen(false)}
          >
            Privacy
          </Link>
          <a
            href={SOURCE_URL}
            target="_blank"
            rel="noreferrer"
            role="menuitem"
            className={item}
            onClick={() => setOpen(false)}
          >
            Source on GitHub
          </a>
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
