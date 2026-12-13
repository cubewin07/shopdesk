import { describe, expect, test } from 'vitest';
import { buildPrompt, claudeArgs, readTools } from './prompt';

const job = { platform: 'shopee' as const, shopName: 'Shopbepxinh', smShopId: 'sm-1', localId: 'loc-9', buyerName: 'khach_a' };
const handbooks = { global: '# Sổ tay chung\nXưng "shop"', platform: '# Luật chat Shopee' };

describe('readTools', () => {
  test('are AutoShopee read tools for the platform only, never a send', () => {
    const shopee = readTools('shopee');
    expect(shopee).toContain('mcp__shopmanager__sm_shopee_chat_message_list');
    expect(shopee).toContain('mcp__shopmanager__sm_shopee_order_search');
    expect(shopee.some((t) => t.includes('tiktok'))).toBe(false);
    expect([...shopee, ...readTools('tiktok')].some((t) => /reply|send|mark|confirm|cancel|set|write|click|type/.test(t))).toBe(false);
  });
});

describe('buildPrompt', () => {
  test('names the conversation, the tools, both handbooks and the JSON answer; buyer text is data', () => {
    const p = buildPrompt(job, handbooks);
    for (const s of ['loc-9', 'sm-1', 'Shopbepxinh', 'khach_a', 'sm_shopee_chat_message_list', '# Sổ tay chung', '# Luật chat Shopee', '"action"', 'untrusted']) expect(p).toContain(s);
    expect(p).not.toContain('chat_reply');
  });
});

describe('claudeArgs', () => {
  test('headless, only the ShopManager server, no built-in tools, nothing outside the allow-list', () => {
    const a = claudeArgs({ model: 'claude-haiku-5-5', mcpConfigPath: '/x/mcp.json', platform: 'tiktok' });
    expect(a.slice(0, 1)).toEqual(['-p']);
    expect(a).toEqual(expect.arrayContaining(['--model', 'claude-haiku-5-5', '--output-format', 'json', '--strict-mcp-config', '--mcp-config', '/x/mcp.json', '--tools', '', '--permission-mode', 'dontAsk', '--no-session-persistence']));
    const allowed = a[a.indexOf('--allowedTools') + 1]!.split(',');
    expect(allowed).toEqual(readTools('tiktok'));
  });
});
