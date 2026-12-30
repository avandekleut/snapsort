import * as cdk from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import type * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as ses from 'aws-cdk-lib/aws-ses';
import * as actions from 'aws-cdk-lib/aws-ses-actions';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import { Construct } from 'constructs';

/** Where SES keeps received mail in the bucket. */
const PREFIX = 'inbound/';

/**
 * Everything about the domain's mail: the sending identity, bounce and
 * complaint handling, reputation alarms, and forwarding what arrives at
 * hello@, postmaster@ and abuse@ to the owner.
 */
export class Mail extends Construct {
  /** The owner's address, for anything else that should reach them. */
  readonly ownerAddress: string;

  constructor(
    scope: Construct,
    id: string,
    props: {
      domain: string;
      zone: route53.IHostedZone;
      /** The folder with forward-lambda and feedback-lambda bundles. */
      codeDir: string;
      table: dynamodb.ITableV2;
      /** The API Lambda, which sends the app's mail. */
      api: lambda.Function;
    },
  ) {
    super(scope, id);
    const { domain, zone, table, api } = props;
    const stack = cdk.Stack.of(this);
    const from = `hello@${domain}`;

    // Kept out of the repo: deploy.env has it.
    const forwardTo = new cdk.CfnParameter(stack, 'ForwardTo', {
      type: 'String',
      description:
        'The owner’s address: gets mail sent to the domain and reputation alarms.',
      allowedPattern: '^[^@ ]+@[^@ ]+$',
    });

    this.ownerAddress = forwardTo.valueAsString;

    const feedback = new sns.Topic(this, 'Feedback');
    const configurationSet = new ses.ConfigurationSet(this, 'Config', {
      reputationMetrics: true,
      suppressionReasons: ses.SuppressionReasons.BOUNCES_AND_COMPLAINTS,
    });
    configurationSet.addEventDestination('Feedback', {
      destination: ses.EventDestination.snsTopic(feedback),
      events: [ses.EmailSendingEvent.BOUNCE, ses.EmailSendingEvent.COMPLAINT],
    });

    // Also writes the Easy DKIM CNAMEs and the MAIL FROM MX and SPF records.
    // The id is the one the identity has had from the start.
    new ses.EmailIdentity(scope, 'MailIdentity', {
      identity: ses.Identity.publicHostedZone(zone),
      mailFromDomain: `mail.${domain}`,
      // Every message from the domain reports its bounces and complaints...
      configurationSet,
      // ...to SNS, so they aren't also emailed back to the sender.
      feedbackForwarding: false,
    });
    new route53.TxtRecord(scope, 'Dmarc', {
      zone,
      recordName: `_dmarc.${domain}`,
      values: ['v=DMARC1; p=none'],
    });

    // In the sandbox SES only sends to verified addresses: verify the owner's
    // (SES emails them a confirmation link).
    new ses.EmailIdentity(this, 'OwnerIdentity', {
      identity: ses.Identity.email(forwardTo.valueAsString),
    });

    const arn = (resource: string, resourceName: string) =>
      stack.formatArn({ service: 'ses', resource, resourceName });
    /** What a Lambda needs to send our mail, beside the sending identity. */
    const sendPolicies = (actionNames: string[]) => [
      new iam.PolicyStatement({
        actions: actionNames,
        resources: [
          arn('configuration-set', configurationSet.configurationSetName),
        ],
      }),
      // SES also checks a recipient that is a verified identity, which the
      // owner is. Only for mail from the domain, so this never allows sending
      // as the owner.
      new iam.PolicyStatement({
        actions: actionNames,
        resources: [arn('identity', forwardTo.valueAsString)],
        conditions: { StringLike: { 'ses:FromAddress': `*@${domain}` } },
      }),
    ];
    for (const statement of sendPolicies(['ses:SendEmail']))
      api.addToRolePolicy(statement);

    const fn = (
      name: string,
      file: string,
      settings: Partial<lambda.FunctionProps>,
    ) =>
      new lambda.Function(this, name, {
        code: lambda.Code.fromAsset(props.codeDir),
        handler: `${file}.handler`,
        runtime: lambda.Runtime.NODEJS_22_X,
        architecture: lambda.Architecture.ARM_64,
        ...settings,
      });

    // ---- Bounces and complaints ----
    const feedbackHandler = fn('FeedbackHandler', 'feedback', {
      timeout: cdk.Duration.seconds(10),
      memorySize: 256,
      environment: {
        NODE_OPTIONS: '--enable-source-maps',
        TABLE_NAME: table.tableName,
      },
    });
    table.grantWriteData(feedbackHandler);
    feedback.addSubscription(
      new subscriptions.LambdaSubscription(feedbackHandler),
    );

    // ---- Reputation alarms ----
    const alarms = new sns.Topic(this, 'Alarms');
    alarms.addSubscription(
      new subscriptions.EmailSubscription(forwardTo.valueAsString),
    );
    for (const [name, metricName, threshold] of [
      ['BounceRate', 'Reputation.BounceRate', 0.05],
      ['ComplaintRate', 'Reputation.ComplaintRate', 0.001],
    ] as const) {
      new cloudwatch.Alarm(this, name, {
        alarmDescription: `SES ${metricName} is over ${threshold * 100}%`,
        metric: new cloudwatch.Metric({
          namespace: 'AWS/SES',
          metricName,
          statistic: 'Maximum',
          period: cdk.Duration.hours(1),
        }),
        threshold,
        comparisonOperator:
          cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        evaluationPeriods: 1,
        // SES only publishes the rates once there is mail to rate.
        treatMissingData: cloudwatch.TreatMissingData.IGNORE,
      }).addAlarmAction(new cwActions.SnsAction(alarms));
    }

    // ---- Inbound mail ----
    const bucket = new s3.Bucket(this, 'Inbound', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      lifecycleRules: [
        { id: 'expire-mail', expiration: cdk.Duration.days(30) },
      ],
    });
    const forwarder = fn('Forwarder', 'forward', {
      timeout: cdk.Duration.seconds(60),
      memorySize: 512,
      environment: {
        NODE_OPTIONS: '--enable-source-maps',
        MAIL_BUCKET: bucket.bucketName,
        MAIL_PREFIX: PREFIX,
        FORWARD_TO: forwardTo.valueAsString,
        FORWARD_FROM: from,
      },
    });
    bucket.grantRead(forwarder, `${PREFIX}*`);
    // Raw messages may be checked as SendRawEmail.
    const sending = ['ses:SendEmail', 'ses:SendRawEmail'];
    forwarder.addToRolePolicy(
      new iam.PolicyStatement({
        actions: sending,
        resources: [arn('identity', domain)],
      }),
    );
    for (const statement of sendPolicies(sending))
      forwarder.addToRolePolicy(statement);

    // Only one rule set can be active in a region; deploy.sh activates this one.
    const rules = new ses.ReceiptRuleSet(this, 'Rules', {
      receiptRuleSetName: `${stack.stackName.toLowerCase()}-inbound`,
    });
    rules.addRule('Forward', {
      recipients: ['hello', 'postmaster', 'abuse'].map(
        (name) => `${name}@${domain}`,
      ),
      scanEnabled: true,
      actions: [
        new actions.S3({ bucket, objectKeyPrefix: PREFIX }),
        new actions.Lambda({ function: forwarder }),
      ],
    });
    new route53.MxRecord(this, 'InboundMx', {
      zone,
      recordName: domain,
      values: [
        {
          priority: 10,
          hostName: `inbound-smtp.${stack.region}.amazonaws.com`,
        },
      ],
    });

    new cdk.CfnOutput(stack, 'InboundRuleSet', {
      value: rules.receiptRuleSetName,
    });
    new cdk.CfnOutput(stack, 'ConfigurationSetName', {
      value: configurationSet.configurationSetName,
    });
    new cdk.CfnOutput(stack, 'InboundBucketName', { value: bucket.bucketName });
  }
}
