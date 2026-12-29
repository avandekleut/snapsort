import { fileURLToPath } from 'node:url';
import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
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
