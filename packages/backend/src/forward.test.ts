import { describe, expect, it } from 'vitest';
import { forwardMessage, MAX_FORWARD_BYTES } from './forward';

const options = {
  from: 'hello@example.com',
  to: 'owner@example.net',
  stored: 's3://bucket/inbound/abc',
};

const original = [
  'Return-Path: <jane@example.org>',
  'DKIM-Signature: v=1; a=rsa-sha256; d=example.org;',
  ' b=abc',
  'From: "Jane Doe" <jane@example.org>',
  'To: hello@example.com',
  'Subject: =?UTF-8?Q?Caf=C3=A9?= and a long',
  ' folded line',
  'Message-ID: <1@example.org>',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed;',
  '\tboundary="b1"',
  '',
  '--b1',
  '',
  'Hello\r\n\r\nfrom: not a header',
  '--b1--',
  '',
].join('\r\n');

const parts = (raw: Buffer) => {
  const text = raw.toString('utf8');
  const at = text.indexOf('\r\n\r\n');
  return { head: text.slice(0, at), body: text.slice(at + 4) };
};

describe('forwardMessage', () => {
  it('sends from our address with Reply-To set to the sender', () => {
    const { head, body } = parts(
      forwardMessage(Buffer.from(original), options),
    );
    const lines = head.split('\r\n');
    expect(lines).toContain(
      'From: "jane@example.org via snapsort" <hello@example.com>',
    );
    expect(lines).toContain('To: owner@example.net');
    expect(lines).toContain('Reply-To: "Jane Doe" <jane@example.org>');
    expect(lines).toContain('X-Original-To: hello@example.com');
    expect(head).toContain(
      'Subject: =?UTF-8?Q?Caf=C3=A9?= and a long\r\n folded line',
    );
    expect(head).toContain('Content-Type: multipart/mixed;\r\n\tboundary="b1"');
    expect(head).not.toMatch(/DKIM-Signature|Return-Path|Message-ID/);
    // The body is untouched.
    expect(body).toBe(original.slice(original.indexOf('\r\n\r\n') + 4));
  });

  it('keeps the sender’s own Reply-To', () => {
    const { head } = parts(
      forwardMessage(
        Buffer.from(
          'From: a@example.org\nReply-To: list@example.org\nSubject: x\n\nhi',
        ),
        options,
      ),
    );
    expect(head).toContain('Reply-To: list@example.org');
    expect(head).toContain('"a@example.org via snapsort"');
  });

  it('cannot be made to add headers through the sender’s name', () => {
    const { head } = parts(
      forwardMessage(
        Buffer.from('From: "x\\" <a"b@example.org>\r\n\r\nhi'),
        options,
      ),
    );
    expect(head.split('\r\n')[0]).toBe(
      'From: "ab@example.org via snapsort" <hello@example.com>',
    );
  });

  it('sends a short notice for a message too large to forward', () => {
    const big = Buffer.concat([
      Buffer.from('From: a@example.org\r\nSubject: Photos\r\n\r\n'),
      Buffer.alloc(MAX_FORWARD_BYTES, 'x'),
    ]);
    const out = forwardMessage(big, options);
    expect(out.length).toBeLessThan(2000);
    const { head, body } = parts(out);
    expect(head).toContain('Subject: Photos');
    expect(head).toContain('Reply-To: a@example.org');
    expect(body).toContain('s3://bucket/inbound/abc');
  });
});
