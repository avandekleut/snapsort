import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { keys, inviteIndexKeys } from '../src/db/keys';
import { sha256 } from '../src/ids';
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
