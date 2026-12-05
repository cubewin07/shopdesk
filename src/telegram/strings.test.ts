import { expect, test } from 'vitest';
import { tg } from './strings.vi';
import { telegramFixture } from './test-helpers';

/** Telegram rejects HTML messages with unknown tags; only <b> is used on purpose. */
const badTags = (s: string) => (s.match(/<\/?[^>]*>/g) ?? []).filter((t) => t !== '<b>' && t !== '</b>');

function allStrings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (typeof v === 'function') return [String((v as (...a: string[]) => unknown)('x', 'y', 'z'))];
  if (v && typeof v === 'object') return Object.values(v).flatMap(allStrings);
  return [];
}

test('every bot string is valid Telegram HTML', () => {
  for (const s of allStrings(tg)) expect(badTags(s), s).toEqual([]);
});

test('/start without a code from a stranger explains pairing in valid HTML', async () => {
  const t = telegramFixture();
  await t.pm('/start', '99');
  const reply = t.port.textsTo('99')[0]!;
  expect(reply).toContain('Tạo mã ghép nối');
  expect(badTags(reply)).toEqual([]);
});
