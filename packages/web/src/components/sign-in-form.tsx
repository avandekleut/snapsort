import { MailCheck } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import { useListSummaries } from '@/lib/lists';
import { requestSignIn, signInWithCode } from '@/lib/me';

/**
 * Email an address, then type the 8-digit code (or follow the link in the
 * mail). Used on the account page, on invite links that need a confirmed
 * email, and after finishing someone else's list.
 */
export function SignInForm({
  intro = 'Sign in to open your lists on other devices. If this address already has lists, you will see those.',
  sendLabel = 'Email me a sign-in link',
  card = false,
  heading,
  subline,
  mergeNote = false,
  defaultEmail = '',
  quietSend = false,
  onSignedIn,
}: {
  intro?: string;
  sendLabel?: string;
  /** The standalone sign-in page: icon, heading and full-width controls. */
  card?: boolean;
  /**
   * With `heading`: a small left-aligned head (no icon) for a card that sits
   * inside another page. `card` takes precedence.
   */
  heading?: string;
  subline?: string;
  /** Under the head, say how many lists on this device will move to the account. */
  mergeNote?: boolean;
  /** Fills the address field to start with; it stays editable. */
  defaultEmail?: string;
  /** An outline send button, for forms inside a card that has its own main action. */
  quietSend?: boolean;
  /** Called once the code was accepted. */
  onSignedIn?: () => void;
}) {
  const [email, setEmail] = useState(defaultEmail);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await requestSignIn(email.trim());
      setSentTo(email.trim());
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signInWithCode(code);
      onSignedIn?.();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  if (sentTo)
    return (
      <form
        key="code"
        onSubmit={(e) => void verify(e)}
        className="flex flex-col gap-3"
      >
        {card ? (
          <CardHead
            icon={<MailCheck className="size-6" />}
            title="Check your email"
            sub={
              <>
                We sent a link and an 8-digit code to{' '}
                <span className="text-foreground">{sentTo}</span>. Open the
                link, or type the code here.
              </>
            }
          />
        ) : (
          <p className="text-sm">
            Check your email, or type the 8-digit code here.
            <span className="block text-muted-foreground">
              We sent a link and a code to {sentTo}.
            </span>
          </p>
        )}
        <Input
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="1234 5678"
          aria-label="8-digit code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {/* Sign in is last: bottom right, and on top when they stack. */}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground"
            onClick={() => {
              setSentTo(null);
              setCode('');
              setError(null);
            }}
          >
            Use another address
          </Button>
          <Button type="submit" disabled={busy || code.trim() === ''}>
            Sign in
          </Button>
        </div>
      </form>
    );

  return (
    <form
      key="email"
      onSubmit={(e) => void send(e)}
      className="flex flex-col gap-3"
    >
      {card ? (
        <CardHead
          icon={
            <img
              src="/favicon.svg"
              alt=""
              aria-hidden="true"
              className="size-14"
            />
          }
          plain
          title="Sign in"
          sub="New or returning, just enter your email. We’ll send a link and a code."
          note={mergeNote}
        />
      ) : heading ? (
        <div className="flex flex-col gap-0.5">
          <h2 className="text-sm font-medium">{heading}</h2>
          {subline && (
            <p className="text-sm text-muted-foreground">{subline}</p>
          )}
          {mergeNote && <MergeNote className="mt-1 text-xs" />}
        </div>
      ) : (
        intro && <p className="text-sm text-muted-foreground">{intro}</p>
      )}
      <Input
        type="email"
        required
        autoComplete="email"
        placeholder="you@example.com"
        aria-label="Email address"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-center sm:justify-end">
        <Button
          type="submit"
          variant={quietSend ? 'outline' : 'default'}
          className="w-full sm:w-auto"
          disabled={busy}
        >
          {sendLabel}
        </Button>
      </div>
    </form>
  );
}

function CardHead({
  icon,
  plain = false,
  title,
  sub,
  note = false,
}: {
  icon: ReactNode;
  note?: boolean;
  /** Show the icon as is, without the tinted circle. */
  plain?: boolean;
  title: string;
  sub: ReactNode;
}) {
  return (
    <div className="mb-2 flex flex-col items-center gap-2 text-center">
      {plain ? (
        icon
      ) : (
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary">
          {icon}
        </span>
      )}
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm text-muted-foreground">{sub}</p>
      {note && <MergeNote className="text-sm" />}
    </div>
  );
}

/** Tell, don't ask: this browser's lists move to the account on sign-in. */
function MergeNote({ className }: { className?: string }) {
  const { lists } = useListSummaries();
  if (lists.length === 0) return null;
  return (
    <p className={className}>
      Your {lists.length === 1 ? '1 list' : `${lists.length} lists`} on this
      device will move to your account.
    </p>
  );
}
