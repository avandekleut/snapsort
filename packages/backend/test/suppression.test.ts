import { describe, expect, it, vi } from 'vitest';
import type { RankingState } from 'shared';
import { isSuppressed } from '../src/db/suppression';
import { recordFeedback } from '../src/feedback';
import {
  Browser,
  deps,
  sampleItems,
  signInAs,
  uniqueEmail,
  waitForMails,
} from './helpers';
import { MAILPIT_API } from './env';

vi.spyOn(console, 'log').mockImplementation(() => {});

const bounce = (address: string, bounceType = 'Permanent') =>
  recordFeedback(deps.db, {
    eventType: 'Bounce',
    bounce: { bounceType, bouncedRecipients: [{ emailAddress: address }] },
  });
const complaint = (address: string, complaintFeedbackType?: string) =>
  recordFeedback(deps.db, {
    eventType: 'Complaint',
    complaint: {
      ...(complaintFeedbackType ? { complaintFeedbackType } : {}),
      complainedRecipients: [{ emailAddress: address }],
    },
  });

async function mailCount(address: string) {
  const res = (await (
    await fetch(
      `${MAILPIT_API}/search?query=${encodeURIComponent(`to:${address}`)}`,
    )
  ).json()) as { messages: unknown[] };
  return res.messages.length;
}

describe('bounce and complaint events', () => {
  it('suppresses hard bounces and complaints, whatever the case', async () => {
    const [hard, named, spam] = [uniqueEmail(), uniqueEmail(), uniqueEmail()];
    await bounce(hard.toUpperCase());
    await bounce(`Some One <${named}>`);
    await complaint(spam, 'abuse');
    for (const address of [hard, named, spam])
      expect(await isSuppressed(deps.db, address)).toBe(true);
  });

  it('ignores transient bounces and not-spam reports', async () => {
    const [full, fine] = [uniqueEmail(), uniqueEmail()];
    await bounce(full, 'Transient');
    await complaint(fine, 'not-spam');
    expect(await isSuppressed(deps.db, full)).toBe(false);
    expect(await isSuppressed(deps.db, fine)).toBe(false);
  });
});

describe('a suppressed address', () => {
  it('gets no sign-in email', async () => {
    const email = uniqueEmail();
    await bounce(email);
    const res = await new Browser().json('/api/auth/email', {
      json: { email },
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('email_failed');
    expect(await mailCount(email)).toBe(0);
  });

  it('gets no invite, reminder or results email', async () => {
    const owner = new Browser();
    await signInAs(owner, uniqueEmail());
    const created = await owner.json('/api/lists', {
      json: {
        name: 'Dinner',
        items: sampleItems(3),
        settings: { ownerRanks: false, mode: 'pickOne' },
      },
    });
    const listId = created.body.list.id as string;
    const ids = created.body.items.map((i: { id: string }) => i.id) as string[];
    const link = (
      await owner.json(`/api/lists/${listId}/invite-link`, { method: 'POST' })
    ).body.link as { token: string };

    const invited = uniqueEmail();
    await complaint(invited);
    const invite = await owner.json(`/api/lists/${listId}/email-invites`, {
      json: { emails: [invited] },
    });
    expect(invite.body.results).toEqual([
      expect.objectContaining({ address: invited, status: 'failed' }),
    ]);
    expect(await mailCount(invited)).toBe(0);

    // Two members who finished ranking, and one who hasn't.
    const members = [];
    for (const ranked of [true, true, false]) {
      const b = new Browser();
      await b.json(`/api/join/${link.token}`, { method: 'POST' });
      const email = uniqueEmail();
      await signInAs(b, email);
      if (ranked) {
        const state: RankingState = {
          sort: { sorted: ids, pending: [], lo: 0, hi: 3, answered: 1 },
          notInterested: [],
          triage: null,
          sidebar: null,
          choice: null,
          milestones: [],
          again: null,
          lastAgain: null,
        };
        const saved = await b.json(`/api/lists/${listId}/ranking`, {
          method: 'PUT',
          json: { expectedVersion: 0, state },
        });
        expect(saved.status).toBe(200);
      }
      await waitForMails(email, 1); // the sign-in code
      await bounce(email);
      members.push(email);
    }

    const reminders = await owner.json(`/api/lists/${listId}/reminders`, {
      method: 'POST',
    });
    expect(reminders.body).toMatchObject({
      sent: 0,
      suppressed: 1,
      failed: 0,
    });

    const run = await owner.json(`/api/lists/${listId}/results/run`, {
      method: 'POST',
    });
    expect(run).toMatchObject({ status: 201 });
    await owner.json(`/api/lists/${listId}`, {
      method: 'PATCH',
      json: { settings: { resultsShared: true } },
    });
    const results = await owner.json(`/api/lists/${listId}/results/email`, {
      method: 'POST',
    });
    expect(results.body).toMatchObject({ sent: 0, suppressed: 2, failed: 0 });
    for (const email of members) expect(await mailCount(email)).toBe(1);
  });
});
