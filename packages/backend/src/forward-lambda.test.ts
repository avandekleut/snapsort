import { beforeEach, describe, expect, it, vi } from 'vitest';

const s3Send = vi.hoisted(() => vi.fn());
const sesSend = vi.hoisted(() => vi.fn().mockResolvedValue({}));

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class {
    send = s3Send;
  },
  GetObjectCommand: class {
    constructor(public input: unknown) {}
  },
}));
vi.mock('@aws-sdk/client-sesv2', () => ({
  SESv2Client: class {
    send = sesSend;
  },
  SendEmailCommand: class {
    constructor(public input: unknown) {}
  },
}));

import { handler } from './forward-lambda';

const event = (spam: string) => ({
  Records: [
    {
      ses: {
        mail: { messageId: 'abc' },
        receipt: {
          spamVerdict: { status: spam },
          virusVerdict: { status: 'PASS' },
        },
      },
    },
  ],
});

beforeEach(() => {
  vi.stubEnv('MAIL_BUCKET', 'mail');
  vi.stubEnv('MAIL_PREFIX', 'inbound/');
  vi.stubEnv('FORWARD_TO', 'owner@example.net');
  vi.stubEnv('FORWARD_FROM', 'hello@example.com');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  s3Send.mockReset().mockResolvedValue({
    Body: {
      transformToByteArray: async () =>
        Buffer.from('From: a@example.org\r\nSubject: x\r\n\r\nhi'),
    },
  });
  sesSend.mockClear();
});

describe('forwarding Lambda', () => {
  it('reads the stored message and sends it to the owner', async () => {
    await handler(event('PASS'));
    expect(s3Send.mock.calls[0]![0].input).toEqual({
      Bucket: 'mail',
      Key: 'inbound/abc',
    });
    const input = sesSend.mock.calls[0]![0].input;
    expect(input.Destination).toEqual({ ToAddresses: ['owner@example.net'] });
    expect(input.FromEmailAddress).toBe('hello@example.com');
    expect(input.Content.Raw.Data.toString()).toContain('Subject: x');
  });

  it('does not forward spam', async () => {
    await handler(event('FAIL'));
    expect(sesSend).not.toHaveBeenCalled();
  });
});
