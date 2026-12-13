import { describe, expect, test } from 'vitest';
import mainConfig from '../../../vite.main.config.mjs';
import { AbortController } from './abort-controller';

describe('abort-controller stand-in for the main bundle', () => {
  test('the main build replaces the abort-controller polyfill', () => {
    const alias = (mainConfig as { resolve?: { alias?: Record<string, string> } }).resolve?.alias ?? {};
    expect(alias['abort-controller']).toMatch(/src\/main\/shims\/abort-controller\.ts$/);
  });

  test("its signal passes node-fetch's AbortSignal check (class named exactly AbortSignal)", () => {
    const proto = Object.getPrototypeOf(new AbortController().signal) as { constructor: { name: string } };
    expect(proto.constructor.name).toBe('AbortSignal');
  });
});
