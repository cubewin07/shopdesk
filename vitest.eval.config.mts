import { defineConfig } from 'vitest/config';

// The autopilot eval calls the real Claude API: never part of `pnpm test`.
export default defineConfig({
  test: {
    include: ['src/**/*.eval.ts'],
    environment: 'node',
  },
});
