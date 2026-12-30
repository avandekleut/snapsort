import { Check, Copy, Share } from 'lucide-react';
import { useState } from 'react';
import type { People } from 'shared';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { messageOf } from '@/lib/api';
import { copyText } from '@/lib/copy';
import type { List } from '@/lib/lists';
import { joinUrl, replaceLink, useInviteLink } from '@/lib/people';
import { showError, showNote } from '@/lib/toast';

const canShare = typeof navigator !== 'undefined' && 'share' in navigator;

/** The list's one invite link: copy it, or swap it for a new one. */
export function InviteLink({ list, people }: { list: List; people: People }) {
  const { token, error: failed, retry } = useInviteLink(list.id, people);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = token ? joinUrl(token) : null;

  async function copy() {
    if (!url) return;
    if (!(await copyText(url)))
      return showError('Couldn’t copy. Select the link and copy it.');
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function share() {
    if (!url) return;
    try {
      await navigator.share({ title: list.name, url });
    } catch {
      // Closing the share sheet is not an error.
    }
  }

  async function replace() {
    setBusy(true);
    setError(null);
    try {
      await replaceLink(list.id);
      setCopied(false);
      setConfirm(false);
      showNote('New link made');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 basis-full truncate rounded-md border bg-muted px-3 py-3 text-sm leading-5 select-all sm:basis-0">
          {url ? url.replace(/^https?:\/\//, '') : failed ? '' : 'One moment…'}
        </p>
        {canShare && (
          <Button
            variant="ghost"
            size="icon"
            className="size-11 shrink-0"
            aria-label="Share link"
            disabled={!url}
            onClick={() => void share()}
          >
            <Share />
          </Button>
        )}
        <Button
          className="h-11 min-w-28 flex-1 sm:flex-none"
          disabled={!url}
          onClick={() => void copy()}
        >
          {copied ? <Check /> : <Copy />}
          <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
        </Button>
      </div>
      {failed ? (
        <div role="alert" className="flex items-center gap-3 text-sm">
          <span className="text-destructive">{messageOf(failed)}</span>
          <Button variant="outline" size="sm" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : (
        <button
          type="button"
          className="flex min-h-9 cursor-pointer items-center self-start text-xs text-muted-foreground underline underline-offset-4 disabled:opacity-50"
          disabled={!url}
          onClick={() => {
            setError(null);
            setConfirm(true);
          }}
        >
          Make a new link
        </button>
      )}
      <ConfirmDialog
        open={confirm}
        title="Make a new link?"
        confirmLabel="Make new link"
        neutral
        busy={busy}
        error={error}
        onConfirm={() => void replace()}
        onClose={() => setConfirm(false)}
      >
        <p>The old link will stop working. People who already joined stay.</p>
      </ConfirmDialog>
    </div>
  );
}
