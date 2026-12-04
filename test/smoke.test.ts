import { expect, test } from 'vitest';

test('test runner works under Electron node', () => {
  expect(1 + 1).toBe(2);
  expect(process.versions.electron).toBeDefined();
});
