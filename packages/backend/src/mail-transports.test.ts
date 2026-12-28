import { beforeEach, describe, expect, it, vi } from 'vitest';

const sesSend = vi.hoisted(() => vi.fn().mockResolvedValue({}));
const sendMail = vi.hoisted(() => vi.fn().mockResolvedValue({}));

vi.mock('@aws-sdk/client-sesv2', () => ({
  SESv2Client: class {
    send = sesSend;
  },
  SendEmailCommand: class {
    constructor(public input: unknown) {}
  },
}));
vi.mock('nodemailer', () => ({
  createTransport: () => ({ sendMail }),
}));

import { sesMailer } from './mail-ses';
import { smtpMailer } from './mail-smtp';

const message = {
  to: 'a@example.test',
  subject: 'Hi',
  text: 'plain',
  html: '<p>rich</p>',
};

beforeEach(() => {
  sesSend.mockClear();
  sendMail.mockClear();
});

describe('sesMailer', () => {
  it('sends the html and the text parts', async () => {
    await sesMailer({ region: 'ca-central-1', from: 'x@example.test' }).send(
      message,
    );
    const input = sesSend.mock.calls[0]![0].input;
    expect(input.Destination).toEqual({ ToAddresses: ['a@example.test'] });
    expect(input.Content.Simple.Body).toEqual({
      Text: { Data: 'plain', Charset: 'UTF-8' },
      Html: { Data: '<p>rich</p>', Charset: 'UTF-8' },
    });
    expect(input.Content.Simple.Headers).toBeUndefined();
  });

  it('passes extra headers', async () => {
    await sesMailer({ region: 'r', from: 'x@example.test' }).send({
      ...message,
      headers: { 'List-Unsubscribe': '<https://x.test/stop>' },
    });
    expect(sesSend.mock.calls[0]![0].input.Content.Simple.Headers).toEqual([
      { Name: 'List-Unsubscribe', Value: '<https://x.test/stop>' },
    ]);
  });
});

describe('smtpMailer', () => {
  it('sends html and text with the from address and headers', async () => {
    await smtpMailer({ host: 'h', port: 1, from: 'x@example.test' }).send({
      ...message,
      headers: { 'List-Unsubscribe': '<https://x.test/stop>' },
    });
    expect(sendMail).toHaveBeenCalledWith({
      from: 'x@example.test',
      ...message,
      headers: { 'List-Unsubscribe': '<https://x.test/stop>' },
    });
  });
});
