import { Link } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import { requestSignIn, signInWithCode, signOut, useMe } from '@/lib/me';

export function AccountPage() {
  const me = useMe();
  const email = me.data?.email;

  return (
    <main className="flex max-w-md flex-col gap-5 py-4">
      <h1 className="text-2xl font-semibold tracking-tight">Account</h1>
      {me.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : me.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {messageOf(me.error)}
        </p>
      ) : email ? (
        <SignedIn email={email} />
      ) : (
        <SignIn />
      )}
      <Link to="/" className="text-sm text-muted-foreground underline">
        Back to your lists
      </Link>
    </main>
  );
}

function SignedIn({ email }: { email: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="flex flex-col gap-3">
      <p className="text-sm">
        Signed in as <strong>{email}</strong>
      </p>
      <Button
        variant="outline"
        className="self-start"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError(null);
          signOut()
            .catch((e: unknown) => setError(messageOf(e)))
            .finally(() => setBusy(false));
        }}
      >
        Sign out
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

function SignIn() {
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
      <p className="text-sm text-muted-foreground">
        Sign in to open your lists on other devices. If this address already has
        lists, you will see those.
      </p>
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
        Email me a sign-in link
      </Button>
    </form>
  );
}
