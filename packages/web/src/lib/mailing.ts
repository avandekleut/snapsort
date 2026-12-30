import { api, failure } from './api';
import { showError, showNote } from './toast';

interface MailSummary {
  sent: number;
  optedOut: number;
  noEmail: number;
  finished: number;
  recentlyReminded: number;
  suppressed: number;
  failed: number;
}

const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);

/** One short line about who got the email and who didn't, and why. */
function describe(s: MailSummary, what: string): string {
  const head = s.sent
    ? `${what} sent to ${people(s.sent)}`
    : `No ${what.toLowerCase()} sent`;
  const skipped = [
    s.recentlyReminded && `${s.recentlyReminded} reminded today already`,
    s.optedOut && `${s.optedOut} turned emails off`,
    s.noEmail && `${s.noEmail} without an email address`,
    s.suppressed && `${s.suppressed} can’t be emailed`,
    s.failed && `${s.failed} failed`,
  ].filter(Boolean);
  return skipped.length ? `${head} (${skipped.join(', ')})` : head;
}

function report(s: MailSummary, what: string) {
  if (s.failed) showError(describe(s, what));
  else showNote(describe(s, what));
}

/** Emails a reminder to everyone who hasn't finished (at most one per person per day). */
export async function emailReminders(listId: string) {
  const res = await api.lists[':id'].reminders.$post({ param: { id: listId } });
  if (!res.ok) throw await failure(res);
  report(await res.json(), 'Reminder');
}

/** Emails everyone their results. The results must be shared first. */
export async function emailResults(listId: string) {
  const res = await api.lists[':id'].results.email.$post({
    param: { id: listId },
  });
  if (!res.ok) throw await failure(res);
  report(await res.json(), 'Results email');
}
