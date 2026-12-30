import type { Db } from './db/client';
import { suppressAddress, type SuppressionReason } from './db/suppression';

/** The parts of an SES event-publishing record (through SNS) that we read. */
export interface SesEvent {
  eventType?: string;
  bounce?: {
    bounceType?: string;
    bouncedRecipients?: { emailAddress?: string }[];
  };
  complaint?: {
    complaintFeedbackType?: string;
    complainedRecipients?: { emailAddress?: string }[];
  };
}

/**
 * Who must not be emailed again: hard bounces (not transient ones, such as a
 * full mailbox) and complaints (not "not-spam" reports).
 */
function toSuppress(event: SesEvent): {
  addresses: string[];
  reason: SuppressionReason;
} {
  const { bounce, complaint } = event;
  const of = (list: { emailAddress?: string }[] = []) =>
    list.flatMap((r) => {
      // "Name <a@b>" or a bare address.
      const address = r.emailAddress?.match(/<([^<>]*)>\s*$/)?.[1];
      return address ?? r.emailAddress ?? [];
    });
  if (event.eventType === 'Bounce' && bounce?.bounceType === 'Permanent')
    return { addresses: of(bounce.bouncedRecipients), reason: 'bounce' };
  if (
    event.eventType === 'Complaint' &&
    complaint?.complaintFeedbackType !== 'not-spam'
  )
    return {
      addresses: of(complaint?.complainedRecipients),
      reason: 'complaint',
    };
  return { addresses: [], reason: 'bounce' };
}

export async function recordFeedback(db: Db, event: SesEvent): Promise<void> {
  const { addresses, reason } = toSuppress(event);
  for (const address of addresses) await suppressAddress(db, address, reason);
  // No addresses in the logs.
  console.log(
    `SES ${event.eventType ?? 'event'}: ${addresses.length} address(es) suppressed`,
  );
}
