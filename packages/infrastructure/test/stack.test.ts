import { fileURLToPath } from 'node:url';
import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import { describe, expect, it } from 'vitest';
import { tableDefinition } from '../../backend/src/db/table';
import { SnapsortStack } from '../lib/snapsort-stack';

// The Lambda code is any folder here: this test is about the template.
const app = new cdk.App();
const template = Template.fromStack(
  new SnapsortStack(app, 'Test', {
    codeDir: fileURLToPath(new URL('../lib', import.meta.url)),
  }),
);

describe('SnapsortStack', () => {
  it('has the same table keys as the backend uses locally', () => {
    const local = tableDefinition('x');
    template.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
      KeySchema: local.KeySchema,
      BillingMode: 'PAY_PER_REQUEST',
      TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true },
      GlobalSecondaryIndexes: [
        Match.objectLike({
          IndexName: local.GlobalSecondaryIndexes![0]!.IndexName,
          KeySchema: local.GlobalSecondaryIndexes![0]!.KeySchema,
        }),
      ],
    });
  });

  it('deletes unattached uploads under tmp/ after a day', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      LifecycleConfiguration: {
        Rules: Match.arrayWith([
          Match.objectLike({
            Id: 'expire-tmp',
            Prefix: 'tmp/',
            ExpirationInDays: 1,
            Status: 'Enabled',
          }),
        ]),
      },
    });
  });

  it('runs the API on Node 22, arm64, behind a Function URL', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Runtime: 'nodejs22.x',
      Architectures: ['arm64'],
    });
    template.resourceCountIs('AWS::Lambda::Url', 1);
  });

  it('routes /api/* to the Lambda, /img/* to the image bucket and the rest to the site', () => {
    const distribution = Object.values(
      template.findResources('AWS::CloudFront::Distribution'),
    )[0]!;
    const config = distribution.Properties.DistributionConfig;
    expect(config.CacheBehaviors.map((b: any) => b.PathPattern).sort()).toEqual(
      ['/api/*', '/img/*'],
    );
    expect(config.DefaultCacheBehavior.FunctionAssociations).toHaveLength(1);
    // The API gets the caller's address, for the invite code limit.
    const api = config.CacheBehaviors.find(
      (b: any) => b.PathPattern === '/api/*',
    );
    expect(api.FunctionAssociations).toHaveLength(1);
    expect(
      JSON.stringify(template.findResources('AWS::CloudFront::Function')),
    ).toContain("request.headers['x-viewer-ip'] = { value: event.viewer.ip }");
    // No distribution-wide error pages: they would turn API 404s into index.html.
    expect(config.CustomErrorResponses).toBeUndefined();
  });

  it('keeps secrets and addresses as NoEcho parameters, not values', () => {
    const params = template.toJSON().Parameters;
    expect(params.SessionSecret.NoEcho).toBe(true);
    expect(params.OriginSecret.NoEcho).toBe(true);
    expect(params.MailFrom).toBeDefined();
    expect(params.AppUrl).toBeDefined();
  });

  it('keeps every bucket private', () => {
    for (const bucket of Object.values(
      template.findResources('AWS::S3::Bucket'),
    )) {
      expect(bucket.Properties.PublicAccessBlockConfiguration).toMatchObject({
        BlockPublicAcls: true,
        RestrictPublicBuckets: true,
      });
    }
  });
});

describe('SnapsortStack with a domain', () => {
  const stack = new cdk.Stack(new cdk.App(), 'Cert');
  const withDomain = Template.fromStack(
    new SnapsortStack(new cdk.App(), 'Test', {
      codeDir: fileURLToPath(new URL('../lib', import.meta.url)),
      domain: {
        name: 'example.com',
        hostedZoneId: 'Z123',
        certificate: acm.Certificate.fromCertificateArn(
          stack,
          'C',
          'arn:aws:acm:us-east-1:111111111111:certificate/x',
        ),
      },
    }),
  );
  const functions = Object.values(
    withDomain.findResources('AWS::CloudFront::Function'),
  ).map((f) => f.Properties.FunctionCode as string);

  /** Runs one of the CloudFront functions on a request. */
  const run = (code: string, host: string, uri: string, querystring = {}) =>
    new Function(`${code}\nreturn handler;`)()({
      viewer: { ip: '192.0.2.1' },
      request: { uri, querystring, headers: { host: { value: host } } },
    });

  it('serves the apex and www, with one function on each behaviour', () => {
    const config = Object.values(
      withDomain.findResources('AWS::CloudFront::Distribution'),
    )[0]!.Properties.DistributionConfig;
    expect(config.Aliases).toEqual(['example.com', 'www.example.com']);
    for (const behaviour of [
      config.DefaultCacheBehavior,
      ...config.CacheBehaviors,
    ])
      expect(behaviour.FunctionAssociations).toHaveLength(1);
    withDomain.resourceCountIs('AWS::Route53::RecordSet', 11);
  });

  it('redirects www to the apex, keeping path and query', () => {
    expect(functions).toHaveLength(3);
    for (const code of functions) {
      const response = run(code, 'www.example.com', '/j/abc', {
        a: { value: '1' },
        b: { value: '2', multiValue: [{ value: '2' }, { value: '3' }] },
      });
      expect(response.statusCode).toBe(301);
      expect(response.headers.location.value).toBe(
        'https://example.com/j/abc?a=1&b=2&b=3',
      );
      expect(run(code, 'd111.cloudfront.net', '/x.js').uri).toBe('/x.js');
    }
  });

  it('reports bounces and complaints, and alarms on the rates', () => {
    withDomain.hasResourceProperties('AWS::SES::EmailIdentity', {
      EmailIdentity: 'example.com',
      ConfigurationSetAttributes: Match.anyValue(),
      FeedbackAttributes: { EmailForwardingEnabled: false },
    });
    withDomain.hasResourceProperties(
      'AWS::SES::ConfigurationSetEventDestination',
      {
        EventDestination: Match.objectLike({
          MatchingEventTypes: ['bounce', 'complaint'],
        }),
      },
    );
    for (const [MetricName, Threshold] of [
      ['Reputation.BounceRate', 0.05],
      ['Reputation.ComplaintRate', 0.001],
    ])
      withDomain.hasResourceProperties('AWS::CloudWatch::Alarm', {
        MetricName,
        Threshold,
        AlarmActions: Match.anyValue(),
      });
  });

  it('receives mail for the owner and keeps it 30 days', () => {
    withDomain.hasResourceProperties('AWS::Route53::RecordSet', {
      Name: 'example.com.',
      Type: 'MX',
    });
    withDomain.hasResourceProperties('AWS::SES::ReceiptRule', {
      Rule: Match.objectLike({
        Recipients: [
          'hello@example.com',
          'postmaster@example.com',
          'abuse@example.com',
        ],
        ScanEnabled: true,
      }),
    });
    withDomain.hasResourceProperties('AWS::S3::Bucket', {
      LifecycleConfiguration: {
        Rules: [Match.objectLike({ Id: 'expire-mail', ExpirationInDays: 30 })],
      },
    });
  });

  it('warns the owner about the monthly cost', () => {
    withDomain.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: {
        BudgetType: 'COST',
        TimeUnit: 'MONTHLY',
        BudgetLimit: { Amount: 10, Unit: 'USD' },
      },
      NotificationsWithSubscribers: [
        ['ACTUAL', 80],
        ['FORECASTED', 100],
      ].map(([NotificationType, Threshold]) =>
        Match.objectLike({
          Notification: Match.objectLike({ NotificationType, Threshold }),
          Subscribers: [
            { SubscriptionType: 'EMAIL', Address: { Ref: 'ForwardTo' } },
          ],
        }),
      ),
    });
  });

  it('sends mail from the domain', () => {
    withDomain.hasResourceProperties('AWS::SES::EmailIdentity', {
      EmailIdentity: 'example.com',
      MailFromAttributes: { MailFromDomain: 'mail.example.com' },
    });
    withDomain.hasResourceProperties('AWS::Route53::RecordSet', {
      Name: '_dmarc.example.com.',
      Type: 'TXT',
    });
  });
});
