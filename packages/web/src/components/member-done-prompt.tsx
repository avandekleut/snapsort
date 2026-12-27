import { useEffect, useState } from 'react';
import { SignInForm } from '@/components/sign-in-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messageOf } from '@/lib/api';
import { useMe } from '@/lib/me';
import { setMyName, useMembership } from '@/lib/people';
import { LIMITS } from 'shared';

const seenKey = (listId: string) => `snapsort.done-prompt.${listId}`;

const wasSeen = (listId: string) => {
  try {
    return localStorage.getItem(seenKey(listId)) !== null;
  } catch {
    return false;
  }
};

/**
 * Shown to someone who joined a list and finished ranking it: the name the
 * owner sees (a random one until they pick), and optionally an email so they
 * can come back from another device. Both are optional, and it never comes
 * back once dealt with.
 */
export function MemberDonePrompt({ listId }: { listId: string }) {
  const membership = useMembership(listId);
  const me = useMe();
  const [hidden, setHidden] = useState(() => wasSeen(listId));
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askEmail, setAskEmail] = useState(false);

  // A different list: read its own "seen" flag.
  useEffect(() => setHidden(wasSeen(listId)), [listId]);

  if (hidden || !membership.data || membership.data.role !== 'member')
    return null;
  const current = membership.data.name ?? '';
  const hasEmail = !!me.data?.email;

  function finish() {
    try {
      localStorage.setItem(seenKey(listId), '1');
    } catch {
      /* private mode: it just shows again next time */
    }
    setHidden(true);
  }

  async function save() {
    const next = (name ?? current).trim();
    setBusy(true);
    setError(null);
    try {
      if (next && next !== current) await setMyName(listId, next);
      finish();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="Add your name"
      className="flex flex-col gap-3 rounded-lg border bg-accent p-4"
    >
      <h2 className="font-medium">Done! Add your name</h2>
      <Input
        aria-label="Your name"
        className="h-12 text-base"
        value={name ?? current}
        maxLength={LIMITS.memberName}
        onChange={(e) => setName(e.target.value)}
      />
      {!hasEmail && (
        <div className="flex flex-col gap-2 text-sm">
          <p>
            and your email to come back from another device or get results{' '}
            <span className="text-muted-foreground">(optional)</span>
          </p>
          {askEmail ? (
            <SignInForm
              intro="We’ll email you a code. Your rankings stay with you."
              sendLabel="Email me a code"
            />
          ) : (
            <Button
              variant="outline"
              className="h-11 self-start"
              onClick={() => setAskEmail(true)}
            >
              Add my email
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" className="h-11" onClick={finish}>
          Not now
        </Button>
        <Button size="lg" disabled={busy} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </section>
  );
}
