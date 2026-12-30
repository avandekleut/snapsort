import { describe, expect, it } from 'vitest';
import type { RankingState } from 'shared';
import { MAILPIT_API } from './env';
import { deps } from './helpers';
import { stopToken } from '../src/email/stop-token';
import { Browser, sampleItems, signInAs, uniqueEmail } from './helpers';

const state = (sorted: string[]): RankingState => ({
  sort: { sorted, pending: [], lo: 0, hi: sorted.length, answered: 1 },
  notInterested: [],
  triage: null,
  sidebar: null,
  choice: null,
  milestones: [],
  again: null,
  lastAgain: null,
});

async function setup(settings: object = {}) {
  const owner = new Browser();
  await signInAs(owner, uniqueEmail());
  await owner.json('/api/me', { method: 'PATCH', json: { name: 'Alex' } });
  const res = await owner.json('/api/lists', {
    json: {
      name: 'Dinner',
      items: sampleItems(3),
      settings: { ownerRanks: false, mode: 'pickOne', ...settings },
    },
  });
  const listId = res.body.list.id as string;
  const ids = res.body.items.map((i: { id: string }) => i.id) as string[];
  const link = (
    await owner.json(`/api/lists/${listId}/invite-link`, { method: 'POST' })
  ).body.link as { token: string };
  return { owner, listId, ids, link };
}
type S = Awaited<ReturnType<typeof setup>>;

async function member(s: S, opts: { email?: boolean; ranked?: boolean } = {}) {
  const b = new Browser();
  expect(
    (await b.json(`/api/join/${s.link.token}`, { method: 'POST' })).status,
  ).toBeLessThan(300);
  const email = opts.email === false ? null : uniqueEmail();
  if (email) await signInAs(b, email);
  if (opts.ranked) {
    const res = await b.json(`/api/lists/${s.listId}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: 0, state: state(s.ids) },
    });
    expect(res.status).toBe(200);
  }
  return { b, email };
}

async function mailsTo(address: string) {
  const res = (await (
    await fetch(
      `${MAILPIT_API}/search?query=${encodeURIComponent(`to:${address}`)}`,
    )
  ).json()) as { messages: { Subject: string }[] };
  return res.messages.map((m) => m.Subject);
}

/** Waits for a mail to `to` whose subject contains `subject`. */
async function waitForSubject(to: string, subject: string) {
  const query = encodeURIComponent(`to:${to} subject:"${subject}"`);
  for (let i = 0; i < 50; i++) {
    const list = (await (
      await fetch(`${MAILPIT_API}/search?query=${query}`)
    ).json()) as { messages: { ID: string; Subject: string }[] };
    const first = list.messages[0];
    if (first) {
      const m = (await (
        await fetch(`${MAILPIT_API}/message/${first.ID}`)
      ).json()) as { Text: string; HTML: string };
      return { subject: first.Subject, text: m.Text, html: m.HTML };
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`No "${subject}" mail for ${to}`);
}
const reminderTo = (to: string) =>
  waitForSubject(to, 'is waiting on your ranking');

const stopPath = (text: string) =>
  text.match(/api\/mail\/stop\?t=[A-Za-z0-9_.-]+/)![0]!;

describe('reminders', () => {
  it('emails people who have not finished, once a day, never the finished', async () => {
    const s = await setup();
    const slow = await member(s);
    const done = await member(s, { ranked: true });
    const noEmail = await member(s, { email: false });
    void noEmail;
    const post = () =>
      s.owner.json(`/api/lists/${s.listId}/reminders`, { method: 'POST' });

    const first = await post();
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      sent: 1,
      finished: 1,
      noEmail: 1,
      recentlyReminded: 0,
    });
    const mail = await reminderTo(slow.email!);
    expect(mail.subject).toBe('Alex is waiting on your ranking for Dinner');
    expect(mail.text).toContain('You haven’t started yet.');
    expect(mail.text).toContain(`/lists/${s.listId}/rank`);
    expect(mail.html).toContain('Continue ranking');
    expect(mail.html).toContain('Stop emails about this list');
    expect(await mailsTo(done.email!)).toHaveLength(1); // only its sign-in code

    // A second tap the same day sends nothing new.
    const again = await post();
    expect(again.body).toMatchObject({ sent: 0, recentlyReminded: 1 });
  });

  it('can only be sent by the owner', async () => {
    const s = await setup();
    const m = await member(s);
    const res = await m.b.json(`/api/lists/${s.listId}/reminders`, {
      method: 'POST',
    });
    expect([403, 404]).toContain(res.status);
  });

  it('two taps at once send one email', async () => {
    const s = await setup();
    const slow = await member(s);
    const both = await Promise.all([
      s.owner.json(`/api/lists/${s.listId}/reminders`, { method: 'POST' }),
      s.owner.json(`/api/lists/${s.listId}/reminders`, { method: 'POST' }),
    ]);
    expect(both.map((r) => r.body.sent).sort()).toEqual([0, 1]);
    await reminderTo(slow.email!);
  });
});

describe('stop emails about this list', () => {
  it('stops reminders and results for that person on that list only', async () => {
    const s = await setup();
    const a = await member(s);
    const other = await setup();
    // The same person, a member of another list too.
    await a.b.json(`/api/join/${other.link.token}`, { method: 'POST' });

    await s.owner.json(`/api/lists/${s.listId}/reminders`, { method: 'POST' });
    const mail = await reminderTo(a.email!);
    const stop = stopPath(mail.text);

    // No sign-in: a fresh browser, GET.
    const stranger = new Browser();
    const page = await stranger.fetch(`/${stop}`);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('No more emails about this list');
    expect(html).toContain('Dinner');

    // Opted out: the next reminder is skipped as opted out (the daily limit is moved back).
    const second = await s.owner.json(`/api/lists/${s.listId}/reminders`, {
      method: 'POST',
    });
    expect(second.body).toMatchObject({ sent: 0, optedOut: 1 });
    // The other list is not affected.
    const third = await other.owner.json(
      `/api/lists/${other.listId}/reminders`,
      {
        method: 'POST',
      },
    );
    expect(third.body).toMatchObject({ sent: 1 });

    // Turning them back on.
    const token = stop.split('t=')[1]!;
    const back = await stranger.fetch(`/api/mail/resume?t=${token}`, {
      method: 'POST',
    });
    expect(back.status).toBe(200);
    expect(await back.text()).toContain('Emails are back on');
  });

  it('one-click POST works and a bad token is refused', async () => {
    const s = await setup();
    const a = await member(s);
    await s.owner.json(`/api/lists/${s.listId}/reminders`, { method: 'POST' });
    const stop = stopPath((await reminderTo(a.email!)).text);
    const b = new Browser();
    expect((await b.fetch(`/${stop}`, { method: 'POST' })).status).toBe(200);
    const bad = await b.fetch(`/${stop.slice(0, -2)}xx`);
    expect(bad.status).toBe(400);
    expect((await b.fetch('/api/mail/stop?t=nonsense')).status).toBe(400);
    expect(
      (
        await s.owner.json(`/api/lists/${s.listId}/reminders`, {
          method: 'POST',
        })
      ).body,
    ).toMatchObject({ sent: 0, optedOut: 1 });
  });
});

describe('results email', () => {
  it('needs shared results, then tells each person the pick, skipping opt-outs', async () => {
    const s = await setup();
    const a = await member(s, { ranked: true });
    const b = await member(s, { ranked: true });
    const stopped = await member(s, { ranked: true });
    const send = () =>
      s.owner.json(`/api/lists/${s.listId}/results/email`, { method: 'POST' });

    expect((await send()).status).toBe(422); // nothing run yet
    expect(
      (
        await s.owner.json(`/api/lists/${s.listId}/results/run`, {
          method: 'POST',
        })
      ).status,
    ).toBe(201);
    expect((await send()).status).toBe(422); // run, but not shared
    await s.owner.json(`/api/lists/${s.listId}`, {
      method: 'PATCH',
      json: { settings: { resultsShared: true } },
    });

    // One person stops emails about the list, with a token made the way the mail makes it.
    const stoppedId = (await stopped.b.me()).id;
    const stopRes = await new Browser().fetch(
      `/api/mail/stop?t=${stopToken(deps.config, s.listId, stoppedId)}`,
    );
    expect(stopRes.status).toBe(200);

    const res = await send();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ sent: 2, optedOut: 1, failed: 0 });

    const mail = await waitForSubject(a.email!, 'Results are in');
    expect(mail.subject).toBe('Results are in for Dinner');
    expect(mail.text).toContain('The group picked Item 1.');
    expect(mail.text).toContain('Stop emails about this list');
    expect(mail.html).toContain('See results');
    await waitForSubject(b.email!, 'Results are in');
    expect(await mailsTo(stopped.email!)).toEqual([
      expect.stringContaining('snapsort code'),
    ]);
  });

  it('says what a draft gave each person', async () => {
    const s = await setup({ mode: 'draft', ownerRanks: false });
    const a = await member(s, { ranked: true });
    await member(s, { ranked: true });
    expect(
      (
        await s.owner.json(`/api/lists/${s.listId}/results/run`, {
          method: 'POST',
        })
      ).status,
    ).toBe(201);
    await s.owner.json(`/api/lists/${s.listId}`, {
      method: 'PATCH',
      json: { settings: { resultsShared: true } },
    });
    const res = await s.owner.json(`/api/lists/${s.listId}/results/email`, {
      method: 'POST',
    });
    expect(res.body.sent).toBe(2);
    const mail = await waitForSubject(a.email!, 'Results are in');
    expect(mail.text).toMatch(/You (got .*choice\)|didn’t get an item)/);
  });
});
