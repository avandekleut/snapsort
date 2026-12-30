import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { forwardMessage } from './forward';

// Lambda entry: run by the SES receipt rule after it stored the message in S3.
const s3 = new S3Client({});
const ses = new SESv2Client({});

interface ReceiptEvent {
  Records: {
    ses: {
      mail: { messageId: string };
      receipt: {
        spamVerdict?: { status: string };
        virusVerdict?: { status: string };
      };
    };
  }[];
}

export async function handler(event: ReceiptEvent): Promise<void> {
  const bucket = process.env.MAIL_BUCKET!;
  const to = process.env.FORWARD_TO!;
  for (const { ses: received } of event.Records) {
    const { mail, receipt } = received;
    const key = `${process.env.MAIL_PREFIX!}${mail.messageId}`;
    // Forwarding spam from our domain would hurt its reputation.
    if (
      receipt.virusVerdict?.status === 'FAIL' ||
      receipt.spamVerdict?.status === 'FAIL'
    ) {
      console.log(`Not forwarded (spam or virus): ${key}`);
      continue;
    }
    const object = await s3.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    const raw = Buffer.from(await object.Body!.transformToByteArray());
    const data = forwardMessage(raw, {
      from: process.env.FORWARD_FROM!,
      to,
      stored: `s3://${bucket}/${key}`,
    });
    await ses.send(
      new SendEmailCommand({
        FromEmailAddress: process.env.FORWARD_FROM!,
        Destination: { ToAddresses: [to] },
        Content: { Raw: { Data: data } },
      }),
    );
    console.log(`Forwarded ${key}`);
  }
}
