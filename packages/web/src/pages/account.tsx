import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { YourNameForm } from '@/components/name-field';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { messageOf } from '@/lib/api';
import { SignInForm } from '@/components/sign-in-form';
import { deleteAccount, signOut, useMe } from '@/lib/me';

export function AccountPage() {
  const me = useMe();
  const navigate = useNavigate();
  const email = me.data?.email;

  if (!me.isPending && !me.isError && !email)
    return (
      <main className="flex flex-1 flex-col items-center pt-[12vh] pb-8">
        <div className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-sm">
          <SignInForm
            card
            mergeNote
            onSignedIn={() => void navigate({ to: '/' })}
          />
        </div>
      </main>
    );

  return (
    <main className="flex max-w-md flex-col gap-5 py-4">
      <h1 className="text-2xl font-semibold tracking-tight">Account</h1>
      {me.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : me.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {messageOf(me.error)}
        </p>
      ) : (
        email && (
          <>
            <SignedIn email={email} />
            <MyName name={me.data?.name ?? ''} />
            <DeleteAccount />
          </>
        )
      )}
    </main>
  );
}

function MyName({ name }: { name: string }) {
  return (
    <section className="flex flex-col gap-2 border-t pt-5">
      <h2 className="text-sm font-medium">Your name</h2>
      <p className="text-sm text-muted-foreground">
        Shown to people on lists you own and in their results. You can change it
        any time.
      </p>
      <YourNameForm key={name} initial={name} />
    </section>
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

function DeleteAccount() {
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
        'Deletes your email address and all your lists, rankings and images.'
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
          <li>your email address and sign-in</li>
          <li>all your lists and their items</li>
          <li>all your rankings, including on other people’s lists</li>
          <li>all uploaded images</li>
        </ul>
        <p className="font-medium">This can’t be undone.</p>
      </ConfirmDialog>
    </section>
  );
}
