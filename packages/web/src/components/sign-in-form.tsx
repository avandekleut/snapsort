import { MailCheck } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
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
  onSignedIn,
}: {
  intro?: string;
  sendLabel?: string;
  /** The standalone sign-in page: icon, heading and full-width controls. */
  card?: boolean;
  /** Called once the code was accepted. */
  onSignedIn?: () => void;
}) {
  const [email, setEmail] = useState('');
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
      <form onSubmit={(e) => void verify(e)} className="flex flex-col gap-3">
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
        <div className={card ? 'flex flex-col gap-2' : 'flex gap-2'}>
          <Button type="submit" disabled={busy || code.trim() === ''}>
            Sign in
          </Button>
          <Button
            type="button"
            variant="ghost"
            className={card ? 'text-muted-foreground' : undefined}
            onClick={() => {
              setSentTo(null);
              setCode('');
              setError(null);
            }}
          >
            Use another address
          </Button>
        </div>
      </form>
    );

  return (
    <form onSubmit={(e) => void send(e)} className="flex flex-col gap-3">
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
          sub="We'll email you a link and a code. No password."
        />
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
      <Button
        type="submit"
        className={card ? undefined : 'self-start'}
        disabled={busy}
      >
        {sendLabel}
      </Button>
    </form>
  );
}

function CardHead({
  icon,
  plain = false,
  title,
  sub,
}: {
  icon: ReactNode;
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
    </div>
  );
}
