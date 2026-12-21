import { EventEmitter } from 'node:events';
import { expect, test, vi } from 'vitest';
import type { Shop } from '../../core/domain';
import { chatProbeHook, combineHooks, reconHook, reconOn } from './wiring';

const shop = (displayName: string) => ({ id: displayName, displayName, platform: 'shopee' }) as Shop;
const page = () => Object.assign(new EventEmitter(), { debugger: Object.assign(new EventEmitter(), { attach: vi.fn(), sendCommand: vi.fn(async () => ({})) }), getURL: () => '' });

test('off in a packaged app and when SHOPDESK_RECON_DIR is unset', () => {
  expect(reconHook({ env: { SHOPDESK_RECON_DIR: '/tmp/x' }, packaged: true, open: vi.fn(), info: vi.fn() })).toBeUndefined();
  expect(reconHook({ env: {}, packaged: false, open: vi.fn(), info: vi.fn() })).toBeUndefined();
});

test('records the named shop only, labelling each page with the shop and view', () => {
  const lines: Record<string, unknown>[] = [];
  const info = vi.fn();
  const hook = reconHook({
    env: { SHOPDESK_RECON_DIR: '/tmp/caps', SHOPDESK_RECON_SHOP: 'Kimcook' },
    packaged: false,
    open: (dir) => ({ file: `${dir}/a.jsonl`, write: (l) => lines.push(l) }),
    info,
  })!.hook;
  expect(info).toHaveBeenCalledWith(expect.stringContaining('/tmp/caps/a.jsonl'));
  const other = page();
  hook(shop('TikTok'), other as never, 'workspace');
  expect(other.debugger.attach).not.toHaveBeenCalled();
  const kim = page();
  hook(shop('Kimcook'), kim as never, 'workspace');
  expect(kim.debugger.attach).toHaveBeenCalled();
  kim.emit('did-navigate', {}, 'https://banhang.shopee.vn/portal/webchat');
  expect(lines).toEqual([{ type: 'nav', view: 'Kimcook/workspace', url: 'https://banhang.shopee.vn/portal/webchat' }]);
});

test('recon is on only in an unpackaged app with SHOPDESK_RECON_DIR', () => {
  expect(reconOn({ SHOPDESK_RECON_DIR: '/x' }, false)).toBe(true);
  expect(reconOn({ SHOPDESK_RECON_DIR: '/x' }, true)).toBe(false);
  expect(reconOn({}, false)).toBe(false);
});

test('chat probe: off when packaged or unset; on the named shop it installs in-page, never a debugger', () => {
  expect(chatProbeHook({ env: { SHOPDESK_CHAT_PROBE: 'Kimcook' }, packaged: true, dir: '/tmp', open: vi.fn(), info: vi.fn() })).toBeUndefined();
  expect(chatProbeHook({ env: {}, packaged: false, dir: '/tmp', open: vi.fn(), info: vi.fn() })).toBeUndefined();
  const hook = chatProbeHook({ env: { SHOPDESK_CHAT_PROBE: 'Kimcook' }, packaged: false, dir: '/tmp/caps', open: (dir) => ({ file: `${dir}/p.jsonl`, write: vi.fn() }), info: vi.fn() })!;
  const executeJavaScript = vi.fn(async () => undefined);
  const kim = Object.assign(page(), { executeJavaScript });
  hook(shop('Kimcook'), kim as never, 'workspace');
  kim.emit('dom-ready');
  expect(executeJavaScript).toHaveBeenCalledTimes(1);
  expect(kim.debugger.attach).not.toHaveBeenCalled();
  const other = Object.assign(page(), { executeJavaScript: vi.fn() });
  hook(shop('TikTok'), other as never, 'workspace');
  other.emit('dom-ready');
  expect(other.executeJavaScript).not.toHaveBeenCalled();
});

test('combineHooks runs every hook that is on', () => {
  expect(combineHooks(undefined, undefined)).toBeUndefined();
  const a = vi.fn();
  const b = vi.fn();
  combineHooks<[number]>(a, undefined, b)!(1);
  expect(a).toHaveBeenCalledWith(1);
  expect(b).toHaveBeenCalledWith(1);
});
