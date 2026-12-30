/**
 * Rewrites mail received for the domain into a forward to the owner. SES only
 * sends from our own domain, so From becomes ours and Reply-To is the original
 * sender. The body (with its attachments) is passed on byte for byte.
 */

/** SES takes up to 40 MB, but most mailboxes refuse far less. */
export const MAX_FORWARD_BYTES = 10 * 1024 * 1024;

export interface ForwardOptions {
  /** Our address, such as hello@example.com. */
  from: string;
  /** The owner's address. */
  to: string;
  /** Where the raw message is kept, named in the notice for one too large. */
  stored: string;
}

/** Headers copied as they are; everything else (DKIM, Return-Path...) is dropped. */
const KEPT = [
  'mime-version',
  'content-type',
  'content-transfer-encoding',
  'content-disposition',
  'subject',
  'date',
  'in-reply-to',
  'references',
];

function splitMessage(raw: Buffer) {
  const crlf = raw.indexOf('\r\n\r\n');
  const lf = raw.indexOf('\n\n');
  const useCrlf = crlf !== -1 && (lf === -1 || crlf < lf);
  const end = useCrlf ? crlf : lf;
  const head = raw.subarray(0, end === -1 ? raw.length : end);
  const body =
    end === -1 ? Buffer.alloc(0) : raw.subarray(end + (useCrlf ? 4 : 2));
  // One entry per header, folded lines included. latin1 keeps every byte.
  const fields = head
    .toString('latin1')
    .split(/\r?\n(?![ \t])/)
    .flatMap((line) => {
      const colon = line.indexOf(':');
      if (colon < 1) return [];
      return {
        name: line.slice(0, colon).trim().toLowerCase(),
        line: line.replace(/\r?\n/g, '\r\n'),
        value: line
          .slice(colon + 1)
          .trim()
          .replace(/\r?\n/g, '\r\n'),
      };
    });
  return { fields, body };
}

/** The bare address in a From value, safe to put in a quoted display name. */
function addressIn(value: string): string {
  const unfolded = value.replace(/\r\n/g, '');
  const found =
    unfolded.match(/<([^<>\s]+@[^<>\s]+)>[^<]*$/)?.[1] ??
    unfolded.match(/[^\s<>"(),;:]+@[^\s<>"(),;:]+/)?.[0] ??
    'unknown sender';
  return found.replace(/[^\x20-\x7e]|["\\]/g, '');
}

export function forwardMessage(raw: Buffer, options: ForwardOptions): Buffer {
  const { fields, body } = splitMessage(raw);
  const value = (name: string) => fields.find((f) => f.name === name)?.value;
  const originalFrom = value('from');
  const originalTo = value('to');
  const replyTo = value('reply-to') ?? originalFrom;
  const sender = addressIn(originalFrom ?? '');
  const envelope = [
    `From: "${sender} via snapsort" <${options.from}>`,
    `To: ${options.to}`,
    ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
    ...(originalFrom ? [`X-Original-From: ${originalFrom}`] : []),
    ...(originalTo ? [`X-Original-To: ${originalTo}`] : []),
  ];
  const message = (headers: string[], content: Buffer) =>
    Buffer.concat([
      Buffer.from(`${headers.join('\r\n')}\r\n\r\n`, 'latin1'),
      content,
    ]);

  if (raw.length > MAX_FORWARD_BYTES) {
    const subject = fields.find((f) => f.name === 'subject');
    return message(
      [
        ...envelope,
        subject?.line ?? 'Subject: (no subject)',
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
      ],
      Buffer.from(
        `A message from ${sender} was too large to forward (${Math.ceil(raw.length / 1024 / 1024)} MB).\r\n` +
          `The original is kept for 30 days at ${options.stored}\r\n`,
      ),
    );
  }
  return message(
    [
      ...envelope,
      ...fields.filter((f) => KEPT.includes(f.name)).map((f) => f.line),
    ],
    body,
  );
}
