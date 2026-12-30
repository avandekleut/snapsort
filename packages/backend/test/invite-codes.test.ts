import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it, vi } from 'vitest';
import { keys, inviteIndexKeys } from '../src/db/keys';
import { sha256 } from '../src/ids';
import { LIMITS } from 'shared';
import {
  Browser,
  deps,
  sampleItems,
  signInAs,
  uniqueEmail,
  waitForMail,
} from './helpers';

/** A signed-in owner with a list and one invite link. */
async function listWithLink() {
  const owner = new Browser();
  await signInAs(owner, uniqueEmail());
  const made = await owner.json('/api/lists', {
    json: { name: 'Coded', items: sampleItems(3) },
  });
  const listId = made.body.list.id as string;
  const res = await owner.json(`/api/lists/${listId}/invite-links`, {
    json: {},
  });
  const link = res.body.link as { id: string; token: string };
  return { owner, listId, link };
}

const open = (token: string) =>
  new Browser().json(`/api/join/${encodeURIComponent(token)}`);

const join = (token: string) =>
  new Browser().json(`/api/join/${encodeURIComponent(token)}`, {
    method: 'POST',
  });

/** The same code typed in different ways. */
const spellings = (code: string) => {
  const [a, b] = [code.slice(0, 5), code.slice(5)];
  return [
    code,
    `${a}-${b}`,
    `${a} ${b}`.toUpperCase(),
    ` ${a}-${b}`.toUpperCase(),
  ];
};

describe('invite codes', () => {
  it('makes short links that open however the code is typed', async () => {
    const { listId, link } = await listWithLink();
    expect(link.token).toMatch(/^[a-km-np-z2-9]{10}$/);
    for (const typed of spellings(link.token)) {
      expect((await open(typed)).body, typed).toMatchObject({
        status: 'ok',
        list: { id: listId },
      });
      expect((await join(typed)).body, typed).toEqual({
        listId,
        joined: true,
      });
    }
  });

  it('emails a /j/ link with a code', async () => {
    const { owner, listId } = await listWithLink();
    const address = uniqueEmail();
    await owner.json(`/api/lists/${listId}/email-invites`, {
      json: { emails: [address] },
    });
    const mail = await waitForMail(address);
    const code = mail.text.match(
      /\/j\/([a-km-np-z2-9]{5}-[a-km-np-z2-9]{5})\b/,
    )![1]!;
    expect((await open(code.toUpperCase().replace('-', ''))).body.status).toBe(
      'ok',
    );
    expect((await join(code)).body).toEqual({ listId, joined: true });
  });

  it('keeps old long tokens working, case and all', async () => {
    const { listId, link } = await listWithLink();
    // A link as it was stored before codes.
    const old = `Zk3vQ1x8n2Lw9sTq7Yb-c4_pA6eUj0MfDgNo${listId.slice(0, 7)}`;
    await deps.db.doc.send(
      new UpdateCommand({
        TableName: deps.db.table,
        Key: keys.inviteLink(listId, link.id),
        UpdateExpression: 'SET #t = :t, GSI1PK = :p',
        ExpressionAttributeNames: { '#t': 'token' },
        ExpressionAttributeValues: {
          ':t': old,
          ':p': inviteIndexKeys(sha256(old)).GSI1PK,
        },
      }),
    );
    expect((await open(old.toLowerCase())).body.status).toBe('invalid');
    expect((await open(old)).body.status).toBe('ok');
    expect((await join(old)).body).toEqual({ listId, joined: true });
  });
});

describe('the limit on unknown codes', () => {
  it('answers 429 after too many from one address, good codes too', async () => {
    const { link } = await listWithLink();
    // Early in a window, so the test can't straddle two.
    const window = LIMITS.joinMissSeconds * 1000;
    const start = Math.floor(Date.now() / window) * window + 1000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    try {
      const guesser = new Browser();
      const from = (ip: string, code: string, method = 'GET') =>
        guesser.json(`/api/join/${code}`, {
          method,
          headers: { 'x-viewer-ip': ip },
        });
      // Good codes don't count.
      expect((await from('203.0.113.7', link.token)).status).toBe(200);
      for (let i = 0; i < LIMITS.joinMisses; i++) {
        // Previews and joins share the count.
        const res = await from(
          '203.0.113.7',
          'aaaaa-aaaaa',
          i % 2 ? 'POST' : 'GET',
        );
        expect(res.status).toBe(i % 2 ? 409 : 200);
      }
      for (const method of ['GET', 'POST']) {
        for (const code of ['aaaaa-aaaaa', link.token]) {
          const res = await from('203.0.113.7', code, method);
          expect(res.status).toBe(429);
          expect(res.body.error).toEqual({
            code: 'rate_limited',
            message: 'Too many tries. Wait a few minutes and try again.',
          });
        }
      }
      // Someone else is unaffected.
      expect((await from('198.51.100.2', link.token)).body.status).toBe('ok');
      // The next window starts over.
      clock.mockReturnValue(start + window);
      expect((await from('203.0.113.7', link.token)).status).toBe(200);
    } finally {
      clock.mockRestore();
    }
  });
});

describe('the invited address in the preview', () => {
  /** A list that needs a confirmed email, and one email invite to it. */
  async function emailInvite(address: string) {
    const { owner, listId, link } = await listWithLink();
    await owner.json(`/api/lists/${listId}`, {
      method: 'PATCH',
      json: { settings: { joinMode: 'email' } },
    });
    await owner.json(`/api/lists/${listId}/email-invites`, {
      json: { emails: [address] },
    });
    const mail = await waitForMail(address);
    const code = mail.text.match(/\/j\/([a-z2-9]{5}-[a-z2-9]{5})\b/)![1]!;
    return { code, link };
  }

  it('is given for an email invite that needs a sign-in, not for a link', async () => {
    const address = uniqueEmail();
    const { code, link } = await emailInvite(address);
    expect((await open(code)).body).toMatchObject({
      needsEmail: true,
      email: address,
    });
    const viaLink = (await open(link.token)).body;
    expect(viaLink.needsEmail).toBe(true);
    expect(viaLink).not.toHaveProperty('email');
  });

  it('is given when the address already has an account', async () => {
    const address = uniqueEmail();
    await signInAs(new Browser(), address);
    const { code } = await emailInvite(address);
    expect((await open(code)).body).toMatchObject({
      signInRequired: true,
      email: address,
    });
  });
});
