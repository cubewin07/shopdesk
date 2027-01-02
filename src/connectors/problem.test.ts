import { expect, test } from 'vitest';
import { z } from 'zod';
import { problemFrom } from './problem';
import { FormatChangedError, UnreachableError } from './registry';
import { ShopManagerError } from './shopmanager/client';

const mismatch = (json: unknown) => z.object({ code: z.literal(0), data: z.object({ list: z.array(z.string()) }) }).safeParse(json).error;

test.each([
  ['a request that could not be made', new UnreachableError('x'), 'unreachable'],
  ['orders in an unknown format', new FormatChangedError('x'), 'changed'],
  ['an answer that lacks what we know', mismatch({ code: 0, data: {} }), 'changed'],
  ['an answer that is itself an error', mismatch({ code: 503, message: 'busy' }), 'products'],
  ['Shop Manager closed', new ShopManagerError('unreachable', 'x'), 'shopmanager_closed'],
  ['Shop Manager refusing the key', new ShopManagerError('unauthorized', 'x'), 'shopmanager_refused'],
  ['Shop Manager failing one call', new ShopManagerError('tool_error', 'x'), 'products'],
  ['anything else', new Error('HTTP 500'), 'products'],
])('%s', (_what, error, problem) => {
  expect(problemFrom(error, 'products')).toBe(problem);
});
