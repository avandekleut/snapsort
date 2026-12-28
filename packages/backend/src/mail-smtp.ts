import { createTransport } from 'nodemailer';
import type { Mailer } from './mail';

/** Local: Mailpit (or any SMTP server). */
export function smtpMailer(options: {
  host: string;
  port: number;
  from: string;
}): Mailer {
  const transport = createTransport({
    host: options.host,
    port: options.port,
    secure: false,
    ignoreTLS: true,
  });
  return {
    async send({ to, subject, text, html, headers }) {
      await transport.sendMail({
        from: options.from,
        to,
        subject,
        text,
        html,
        ...(headers ? { headers } : {}),
      });
    },
  };
}
