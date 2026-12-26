import { Link, useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import {
  deleteAccount,
  requestSignIn,
  signInWithCode,
  signOut,
  useMe,
} from '@/lib/me';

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
      {!me.isPending && !me.isError && <DeleteAccount signedIn={!!email} />}
      <div className="flex gap-4 text-sm text-muted-foreground">
        <Link to="/" className="underline">
          Back to your lists
        </Link>
        <Link to="/privacy" className="underline">
          Privacy
        </Link>
      </div>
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

function DeleteAccount({ signedIn }: { signedIn: boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
      setOpen(false);
      await navigate({ to: '/' });
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-2 border-t pt-5">
      <h2 className="text-sm font-medium">Delete my account</h2>
      <p className="text-sm text-muted-foreground">
        {signedIn
          ? 'Deletes your email address and all your lists, rankings and images.'
          : 'Deletes everything this browser has made: all your lists, rankings and images.'}
      </p>
      <Button
        variant="destructive"
        className="self-start"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        Delete my account
      </Button>
      <ConfirmDialog
        open={open}
        title="Delete your account?"
        confirmLabel="Delete account"
        busy={busy}
        error={error}
        onConfirm={() => void confirm()}
        onClose={() => setOpen(false)}
      >
        <p>This permanently deletes:</p>
        <ul className="list-disc pl-5">
          {signedIn && <li>your email address and sign-in</li>}
          <li>all your lists and their items</li>
          <li>all your rankings, including on other people’s lists</li>
          <li>all uploaded images</li>
        </ul>
        <p className="font-medium">This can’t be undone.</p>
      </ConfirmDialog>
    </section>
  );
}
