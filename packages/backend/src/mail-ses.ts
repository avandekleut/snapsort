import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import type { Mailer } from './mail';

/** Production: Amazon SES. The from address must belong to a verified identity. */
export function sesMailer(options: { region: string; from: string }): Mailer {
  const client = new SESv2Client({ region: options.region });
  return {
    async send({ to, subject, text, html, headers }) {
      await client.send(
        new SendEmailCommand({
          FromEmailAddress: options.from,
          Destination: { ToAddresses: [to] },
          Content: {
            Simple: {
              Subject: { Data: subject, Charset: 'UTF-8' },
              Body: {
                Text: { Data: text, Charset: 'UTF-8' },
                Html: { Data: html, Charset: 'UTF-8' },
              },
              ...(headers && Object.keys(headers).length > 0
                ? {
                    Headers: Object.entries(headers).map(([Name, Value]) => ({
                      Name,
                      Value,
                    })),
                  }
                : {}),
            },
          },
        }),
      );
    },
  };
}
