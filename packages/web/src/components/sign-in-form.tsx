import { useState, type FormEvent } from 'react';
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
  onSignedIn,
}: {
  intro?: string;
  sendLabel?: string;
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
        <p className="text-sm">
          Check your email, or type the 8-digit code here.
          <span className="block text-muted-foreground">
            We sent a link and a code to {sentTo}.
          </span>
        </p>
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
        <div className="flex gap-2">
          <Button type="submit" disabled={busy || code.trim() === ''}>
            Sign in
          </Button>
          <Button
            type="button"
            variant="ghost"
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
      {intro && <p className="text-sm text-muted-foreground">{intro}</p>}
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
      <Button type="submit" className="self-start" disabled={busy}>
        {sendLabel}
      </Button>
    </form>
  );
}
