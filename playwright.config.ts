import { defineConfig } from '@playwright/test';

// Test windows stay behind whatever the person is doing (every launch passes process.env on).
process.env.SHOPDESK_BACKGROUND ??= '1';

export default defineConfig({
  testDir: 'test/e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 60_000,
  workers: 1,
  reporter: 'list',
});
