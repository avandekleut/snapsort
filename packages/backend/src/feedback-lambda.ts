import { createDb } from './db/client';
import { recordFeedback, type SesEvent } from './feedback';

// Lambda entry: SES bounce and complaint events, delivered by SNS.
const db = createDb({
  table: process.env.TABLE_NAME!,
  region: process.env.AWS_REGION!,
});

export async function handler(event: {
  Records: { Sns: { Message: string } }[];
}): Promise<void> {
  for (const record of event.Records)
    await recordFeedback(db, JSON.parse(record.Sns.Message) as SesEvent);
}
