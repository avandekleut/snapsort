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
// different regions. Nothing is looked up, so `cdk synth` needs no credentials.
const account = '<account-id>';
const domain = {
  name: 'snapsort.page',
  hostedZoneId: '<hosted-zone-id>',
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
