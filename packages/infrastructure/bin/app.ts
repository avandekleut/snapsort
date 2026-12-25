import { fileURLToPath } from 'node:url';
import * as cdk from 'aws-cdk-lib';
import { bundleBackend } from '../lib/bundle';
import { SnapsortStack } from '../lib/snapsort-stack';

// Bundle the Lambda first (esbuild is async), then describe the stack.
const codeDir = fileURLToPath(new URL('../dist/api', import.meta.url));
await bundleBackend(
  fileURLToPath(new URL('../../backend/src/lambda.ts', import.meta.url)),
  codeDir,
);

// No env: the stack is environment-agnostic, so `cdk synth` needs no credentials.
const app = new cdk.App();
new SnapsortStack(app, 'Snapsort', { codeDir });
