import { defineConfig } from 'vitest/config';

// Needs `yarn db:up` first: DynamoDB Local, MinIO and Mailpit.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
