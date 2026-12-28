export interface MailMessage {
  to: string;
  subject: string;
  /** The plain-text part (every email has one). */
  text: string;
  /** The HTML part. */
  html: string;
  /** Extra headers, such as List-Unsubscribe. */
  headers?: Record<string, string>;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
