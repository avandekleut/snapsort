import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { SignInForm } from '@/components/sign-in-form';
import { Button } from '@/components/ui/button';
import { ApiFailure, messageOf } from '@/lib/api';
import { joinList, previewKey, useJoinPreview } from '@/lib/people';
import { queryClient } from '@/lib/query';
import { joinRoute } from '@/router';

const problems = {
  invalid: [
    'This invite link doesn’t work',
    'It may have been reset or deleted. Ask for a new one.',
  ],
  disabled: [
    'This invite link has been turned off',
    'Ask the person who sent it for a new one.',
  ],
  expired: [
    'This invite link has expired',
    'Ask the person who sent it for a new one.',
  ],
  full: [
    'This invite link has reached its limit',
    'Ask the person who sent it for a new one.',
  ],
  removed: [
    'The list owner removed you from this list',
    'Ask the owner to send you an email invite if you should be back in.',
  ],
  listFull: ['This list is full', 'Ask the list owner to make room.'],
  used: [
    'This email invite has already been used',
    'Each email invite is for one person. Ask for a new one.',
  ],
} as const;

/** What an invite link opens to: who invited you, what to rank, and Join. */
export function JoinPage() {
  const { token } = joinRoute.useParams();
  const preview = useJoinPreview(token);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join() {
    setBusy(true);
    setError(null);
    try {
      const listId = await joinList(token);
      await navigate({ to: '/lists/$listId', params: { listId } });
    } catch (e) {
      setError(messageOf(e));
      // The invite may have changed under us (turned off, full, email needed).
      if (e instanceof ApiFailure)
        void queryClient.invalidateQueries({ queryKey: previewKey(token) });
    } finally {
      setBusy(false);
    }
  }

  if (preview.isPending)
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        Opening the invite…
      </p>
    );
  if (preview.isError)
    return (
      <main className="flex max-w-md flex-col gap-3 py-6">
        <p role="alert" className="text-sm text-destructive">
          {messageOf(preview.error)}
        </p>
        <Button
          variant="outline"
          className="self-start"
          onClick={() => void preview.refetch()}
        >
          Try again
        </Button>
      </main>
    );

  const p = preview.data;
  if (p.status !== 'ok' || !p.list) {
    const [title, hint] = problems[p.status === 'ok' ? 'invalid' : p.status];
    return (
      <main className="flex max-w-md flex-col gap-3 py-6">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{hint}</p>
        <Link to="/" className="text-sm underline">
          Go to your lists
        </Link>
      </main>
    );
  }

  const { list } = p;
  const items = `${list.itemCount} item${list.itemCount === 1 ? '' : 's'}`;

  return (
    <main className="flex max-w-md flex-col gap-5 py-6">
      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">
          {list.ownerName ?? 'Someone'} invited you to rank
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">{list.name}</h1>
        <p className="text-sm text-muted-foreground">{items}</p>
      </div>

      {p.signInRequired ? (
        <section className="flex flex-col gap-3">
          <p className="text-sm">
            This invite was sent to an address that already has an account. Sign
            in with it to open the list.
          </p>
          <SignInForm
            key={token}
            defaultEmail={p.email}
            intro="We’ll email you a code."
            sendLabel="Email me a code"
            onSignedIn={() => void join()}
          />
        </section>
      ) : p.needsEmail ? (
        <section className="flex flex-col gap-3">
          <p className="text-sm">
            This list asks you to confirm your email address before you join.
          </p>
          <SignInForm
            key={token}
            defaultEmail={p.email}
            intro="We’ll email you a code. If this address already has lists, you will see those too."
            sendLabel="Email me a code"
            onSignedIn={() => void join()}
          />
        </section>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {p.alreadyMember
              ? 'You are already in this list.'
              : 'You pick between two items at a time until everything is in order. No account needed.'}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end">
            <Button size="lg" disabled={busy} onClick={() => void join()}>
              {p.alreadyMember ? 'Open list' : 'Join'}
            </Button>
          </div>
        </>
      )}
    </main>
  );
}
