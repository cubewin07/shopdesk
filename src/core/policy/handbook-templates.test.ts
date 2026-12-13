import { describe, expect, test } from 'vitest';
import globalHandbook from '../../../config/handbooks/global.vi.md?raw';
import { checkContent } from './guard';

/** The lines of the owner's approved templates ("Mẫu trả lời đã duyệt"); each line is sent as one message. */
function templateLines(md: string): string[] {
  const lines = md.split('\n');
  const start = lines.findIndex((l) => l.startsWith('## Mẫu trả lời đã duyệt'));
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    if (!line.trim() || line.startsWith('#') || line.startsWith('**/') || line.startsWith('Chủ shop đã duyệt')) continue;
    out.push(line.trim());
  }
  return out;
}

describe("the owner's approved templates in the global handbook", () => {
  const lines = templateLines(globalHandbook);

  test('are all there, addressing the buyer as anh/chị and never "bạn"', () => {
    expect((globalHandbook.match(/^\*\*\//gm) ?? []).length).toBe(24);
    expect(lines.join(' ')).toMatch(/anh\/chị/);
    expect(lines.filter((l) => /\bbạn\b/i.test(l))).toEqual([]);
  });

  test.each(['shopee', 'tiktok', 'lazada'] as const)('every line passes the %s content guard', (platform) => {
    const blocked = lines
      .map((text) => ({ text, r: checkContent({ platform, text, sellerMessagesSinceBuyer: 0, lastBuyerMessageAt: new Date().toISOString(), now: new Date() }) }))
      .filter((x) => !x.r.ok);
    expect(blocked).toEqual([]);
  });
});
