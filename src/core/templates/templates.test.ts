import { describe, expect, test } from 'vitest';
import { loadTemplates, matchTemplate } from './templates';

const id = (...texts: string[]) => matchTemplate(texts)?.id ?? null;

describe('quick-reply templates', () => {
  test('loads the owner’s 24 replies', () => {
    expect(loadTemplates()).toHaveLength(24);
  });

  test('matches /ship on "phí ship bao nhiêu vậy shop"', () => {
    expect(matchTemplate(['phí ship bao nhiêu vậy shop'])).toMatchObject({ id: 'ship', escalate: false });
  });

  test.each([
    ['nồi này dùng bếp từ được không', 'beptu'],
    ['bảo hành mấy năm vậy', 'baohanh'],
    ['nhà 4 người nên chọn size nào', 'size'],
    ['lớp chống dính bị tróc', 'troc'],
  ])('%s → %s', (text, expected) => {
    expect(id(text)).toBe(expected);
  });

  test('no match on mixed question returns null', () => {
    expect(id('phí ship bao nhiêu, nồi này bảo hành bao lâu')).toBeNull();
  });

  test('greeting alone gets /chao; greeting plus a question gets the question', () => {
    expect(id('Shop ơi')).toBe('chao');
    expect(id('shop ơi', 'phí ship bao nhiêu')).toBe('ship');
  });

  test('long messages never match', () => {
    expect(id(`phí ship bao nhiêu ${'x'.repeat(200)}`)).toBeNull();
  });

  test('"trả lời" is not a return request', () => {
    expect(id('sao shop không trả lời')).toBeNull();
  });

  test('every template passes the keyword guard text checks it is built for', () => {
    for (const t of loadTemplates()) expect(t.text.startsWith('Dạ') || t.text.startsWith('Shop')).toBe(true);
  });
});
