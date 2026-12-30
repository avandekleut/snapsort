import { fileURLToPath } from 'node:url';
import * as cdk from 'aws-cdk-lib';
import { bundleBackend } from '../lib/bundle';
import { CertificateStack } from '../lib/certificate-stack';
import { SnapsortStack } from '../lib/snapsort-stack';

// Bundle the Lambdas first (esbuild is async), then describe the stack.
const codeDir = fileURLToPath(new URL('../dist/api', import.meta.url));
await bundleBackend(
  {
    index: fileURLToPath(
      new URL('../../backend/src/lambda.ts', import.meta.url),
    ),
    forward: fileURLToPath(
      new URL('../../backend/src/forward-lambda.ts', import.meta.url),
    ),
    feedback: fileURLToPath(
      new URL('../../backend/src/feedback-lambda.ts', import.meta.url),
    ),
  },
  codeDir,
);

// The one account deploys go to, spelled out because the two stacks are in
// different regions; scripts/deploy.sh passes it and the hosted zone from
// deploy.env. Without them (`yarn synth`) placeholders do: nothing is looked
// up, so synthesising needs no credentials, and they can't be deployed to.
const { AWS_ACCOUNT, HOSTED_ZONE_ID } = process.env;
if (!AWS_ACCOUNT !== !HOSTED_ZONE_ID)
  throw new Error('Set both AWS_ACCOUNT and HOSTED_ZONE_ID, or neither');
const account = AWS_ACCOUNT || '000000000000';
const domain = {
  name: 'snapsort.page',
  hostedZoneId: HOSTED_ZONE_ID || 'ZPLACEHOLDER',
};

const app = new cdk.App();
const { certificate } = new CertificateStack(app, 'SnapsortCert', {
  env: { account, region: 'us-east-1' },
  crossRegionReferences: true,
  domain,
});
new SnapsortStack(app, 'Snapsort', {
  env: { account, region: 'ca-central-1' },
  crossRegionReferences: true,
  codeDir,
  domain: { ...domain, certificate },
});
