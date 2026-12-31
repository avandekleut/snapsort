import { Hono } from 'hono';
import { cutOf, personProgress, type List, type MyResults } from 'shared';
import { requireList } from '../access';
import { getList, getItemIds } from '../db/lists';
import {
  claimReminder,
  listMembers,
  progressByUser,
  releaseReminder,
  setMailOptOut,
  type MemberRow,
} from '../db/members';
import { getRunMeta } from '../db/results';
import { countHits, getUser } from '../db/users';
import type { Deps } from '../deps';
import { esc } from '../email/layout';
import { readStopToken, stopToken } from '../email/stop-token';
import {
  oneLine,
  reminderEmail,
  resultsEmail,
  type ResultsFor,
} from '../email/templates';
import { ApiError } from '../errors';
import { myResultsOf } from './results';
import { SuppressedAddressError } from '../mail-suppression';
import { userOf, type SessionEnv } from '../session';

const DAY_MS = 24 * 3600 * 1000;
const RESULTS_EMAILS_PER_DAY = 3;

export interface MailSummary {
  sent: number;
  /** Chose "Stop emails about this list". */
  optedOut: number;
  /** Signed in without an email address, so there is nowhere to send. */
  noEmail: number;
  /** Reminder only: already finished, or reminded in the last day. */
  finished: number;
  recentlyReminded: number;
  /** Earlier mail to them bounced or was marked as spam. */
  suppressed: number;
  failed: number;
}

const emptySummary = (): MailSummary => ({
  sent: 0,
  optedOut: 0,
  noEmail: 0,
  finished: 0,
  recentlyReminded: 0,
  suppressed: 0,
  failed: 0,
});

/** Sends in small batches so a big list doesn't open hundreds of connections. */
async function inBatches<T>(items: T[], each: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += 5)
    await Promise.all(items.slice(i, i + 5).map(each));
}

function unsubscribeHeaders(stopUrl: string) {
  return {
    'List-Unsubscribe': `<${stopUrl}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

/** What a shared run means for one person, or null if they weren't counted. */
function resultsFor(list: List, mine: MyResults): ResultsFor | null {
  if (!mine.shared || !mine.included) return null;
  const v = mine.voting;
  if (!v) {
    return {
      kind: 'draft',
      got: [...mine.mine]
        .sort((a, b) => a.rank - b.rank)
        .map((m) => ({ label: m.label, rank: m.unwanted ? null : m.rank })),
    };
  }
  const k = list.settings.mode === 'pickOne' ? 1 : list.settings.topN;
  const cut = cutOf(v.ranking.order, k, v.run.resolutions);
  const label = new Map(v.ranking.order.map((o) => [o.id, o.label]));
  const named = (ids: string[]) => ids.flatMap((id) => label.get(id) ?? []);
  // An unsettled tie at the cut-off: say who is in it.
  const top = cut.tie ? [...cut.top, ...cut.tie.ids] : cut.top;
  const labels = named(top);
  if (labels.length === 0) return null;
  if (list.settings.mode === 'pickOne')
    return { kind: 'pick', label: labels[0]!, tied: cut.tie !== null };
  return { kind: 'shortlist', labels };
}

/** Owner-only: email everyone the results, or remind people who haven't finished. */
export function mailingRoutes(deps: Deps) {
  const { db, config, mailer } = deps;

  async function ownerName(list: List) {
    return oneLine((await getUser(db, list.ownerId))?.name ?? 'The list owner');
  }

  /** Sample people have nowhere to be emailed, and aren't counted. */
  async function realMembers(listId: string) {
    return (await listMembers(db, listId)).filter((m) => !m.sample);
  }

  return new Hono<SessionEnv>()
    .post('/:id/results/email', async (c) => {
      const list = await requireList(db, c.req.param('id'), userOf(c), 'edit');
      if (!list.settings.resultsShared)
        throw new ApiError(
          422,
          'invalid_state',
          'Share the results before emailing them',
        );
      if (!(await getRunMeta(db, list.id)))
        throw new ApiError(422, 'invalid_state', 'There are no results yet');
      if (
        (await countHits(db, `results-email:${list.id}`, 1, 24 * 3600)) >
        RESULTS_EMAILS_PER_DAY
      )
        throw new ApiError(
          429,
          'rate_limited',
          'Results have already been emailed a few times today',
        );
      const owner = await ownerName(list);
      const summary = emptySummary();
      await inBatches(await realMembers(list.id), async (m) => {
        if (m.mailOptOut) return void summary.optedOut++;
        const email = (await getUser(db, m.userId))?.email;
        if (!email) return void summary.noEmail++;
        const result = resultsFor(list, await myResultsOf(db, list, m.userId));
        if (!result) return;
        const stopUrl = `${config.APP_URL}/api/mail/stop?t=${stopToken(config, list.id, m.userId)}`;
        try {
          await mailer.send({
            to: email,
            ...resultsEmail({
              appUrl: config.APP_URL,
              listName: oneLine(list.name),
              owner,
              url: `${config.APP_URL}/lists/${list.id}/results`,
              stopUrl,
              result,
            }),
            headers: unsubscribeHeaders(stopUrl),
          });
          summary.sent++;
        } catch (error) {
          if (error instanceof SuppressedAddressError)
            return void summary.suppressed++;
          console.error('Results email failed to send', error);
          summary.failed++;
        }
      });
      return c.json(summary);
    })
    .post('/:id/reminders', async (c) => {
      const list = await requireList(db, c.req.param('id'), userOf(c), 'edit');
      const [members, itemIds] = await Promise.all([
        realMembers(list.id),
        getItemIds(db, list.id),
      ]);
      const progress = await progressByUser(db, list.id, itemIds);
      const owner = await ownerName(list);
      const summary = emptySummary();
      await inBatches(members, async (m: MemberRow) => {
        const p = progress.get(m.userId) ?? personProgress(itemIds, null);
        if (p.done) return void summary.finished++;
        if (m.mailOptOut) return void summary.optedOut++;
        const email = (await getUser(db, m.userId))?.email;
        if (!email) return void summary.noEmail++;
        // One reminder per person per list per day: a conditional write.
        const at = new Date();
        if (!(await claimReminder(db, list.id, m.userId, at, DAY_MS)))
          return void summary.recentlyReminded++;
        const stopUrl = `${config.APP_URL}/api/mail/stop?t=${stopToken(config, list.id, m.userId)}`;
        try {
          await mailer.send({
            to: email,
            ...reminderEmail({
              appUrl: config.APP_URL,
              listName: oneLine(list.name),
              owner,
              percent: p.percent,
              url: `${config.APP_URL}/lists/${list.id}/rank`,
              stopUrl,
            }),
            headers: unsubscribeHeaders(stopUrl),
          });
          summary.sent++;
        } catch (error) {
          await releaseReminder(db, list.id, m.userId, at);
          if (error instanceof SuppressedAddressError)
            return void summary.suppressed++;
          console.error('Reminder email failed to send', error);
          summary.failed++;
        }
      });
      return c.json(summary);
    });
}

const PAGE_STYLE = `body{margin:0;padding:24px 16px;font-family:system-ui,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;background:#fcfaf6;color:#171a24;line-height:1.5}
main{max-width:440px;margin:0 auto;background:#fff;border:1px solid #e1ded7;border-radius:14px;padding:24px}
h1{font-size:20px;margin:0 0 12px}p{margin:0 0 14px}.m{color:#646975;font-size:14px}
button{font:inherit;font-weight:600;color:#fff;background:#555de3;border:0;border-radius:10px;padding:12px 22px;cursor:pointer}
.b{font-weight:700;font-size:20px;margin-bottom:16px}.b span{color:#555de3}
@media (prefers-color-scheme:dark){body{background:#0f1118;color:#f1eee7}main{background:#191d27;border-color:#2f333d}.m{color:#999eab}button{background:#8393ff;color:#080b14}.b span{color:#8393ff}}`;

function page(title: string, body: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>${PAGE_STYLE}</style></head><body><main><div class="b">snap<span>sort</span></div><h1>${esc(title)}</h1>${body}</main></body></html>`;
}

/**
 * The public, no-sign-in side of "Stop emails about this list". A GET stops
 * them straight away (the link is one click); a POST does the same, for mail
 * clients' one-click unsubscribe; `resume` turns them back on.
 */
export function stopRoutes(deps: Deps) {
  const { db, config } = deps;

  async function set(token: string, optOut: boolean) {
    const who = readStopToken(config, token);
    if (!who) return null;
    const list = await getList(db, who.listId);
    await setMailOptOut(db, who.listId, who.userId, optOut);
    return { list, who };
  }

  const bad = () =>
    page(
      'This link doesn’t work',
      '<p>It may have been cut off. Open the email again and use its link.</p>',
    );

  return new Hono()
    .get('/stop', async (c) => {
      const token = c.req.query('t') ?? '';
      const done = await set(token, true);
      c.header('Cache-Control', 'no-store');
      if (!done) return c.html(bad(), 400);
      const name = done.list ? esc(oneLine(done.list.name)) : 'this list';
      return c.html(
        page(
          'No more emails about this list',
          `<p>You won’t get results or reminder emails about <strong>${name}</strong> any more. Emails about other lists are not affected.</p>
<form method="post" action="/api/mail/resume?t=${esc(encodeURIComponent(token))}"><p class="m">Changed your mind?</p><button type="submit">Turn emails back on</button></form>`,
        ),
      );
    })
    .post('/stop', async (c) => {
      const done = await set(c.req.query('t') ?? '', true);
      return done ? c.json({ ok: true }) : c.json({ ok: false }, 400);
    })
    .post('/resume', async (c) => {
      const done = await set(c.req.query('t') ?? '', false);
      c.header('Cache-Control', 'no-store');
      if (!done) return c.html(bad(), 400);
      const name = done.list ? esc(oneLine(done.list.name)) : 'this list';
      return c.html(
        page(
          'Emails are back on',
          `<p>You’ll get results and reminder emails about <strong>${name}</strong> again.</p>`,
        ),
      );
    });
}
