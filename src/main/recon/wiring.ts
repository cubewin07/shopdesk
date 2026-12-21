import path from 'node:path';
import { writeFileSync } from 'node:fs';
import type { WebContents } from 'electron';
import type { Shop } from '../../core/domain';
import { attachRecorder, openCaptureFile, type Line, type RecordedTarget } from './recorder';
import { attachChatProbe, type ProbeTarget } from './chat-probe';

/**
 * The recon recorder's hook for ElectronViewHost (Phase 8). Dev only: never in a packaged app, and
 * only when SHOPDESK_RECON_DIR is set. SHOPDESK_RECON_SHOP limits it to one shop by display name.
 */
export function reconOn(env: Record<string, string | undefined>, packaged: boolean): boolean {
  return !packaged && Boolean(env.SHOPDESK_RECON_DIR);
}

export function reconHook(d: {
  env: Record<string, string | undefined>;
  packaged: boolean;
  open?: (dir: string) => { file: string; write: (line: Line) => void };
  info: (msg: string) => void;
}): { hook: (shop: Shop, wc: WebContents, label: string) => void; write: (line: Line) => void } | undefined {
  const dir = d.env.SHOPDESK_RECON_DIR;
  if (!reconOn(d.env, d.packaged) || !dir) return undefined;
  const only = d.env.SHOPDESK_RECON_SHOP;
  const capture = (d.open ?? openCaptureFile)(dir);
  d.info(`recon recorder on${only ? ` for ${only}` : ''}: ${capture.file}`);
  return {
    write: capture.write,
    hook: (shop, wc, label) => {
      if (only && shop.displayName !== only) return;
      attachRecorder(wc as unknown as RecordedTarget, `${shop.displayName}/${label}`, capture.write);
    },
  };
}

/**
 * The in-page chat probe's hook (Phase 10). Dev only, and only with SHOPDESK_CHAT_PROBE=<shop display
 * name>. It never attaches a debugger, so Shopee's verification prompt isn't triggered.
 */
export function chatProbeHook(d: {
  env: Record<string, string | undefined>;
  packaged: boolean;
  dir: string;
  open?: (dir: string) => { file: string; write: (line: Line) => void };
  info: (msg: string) => void;
}): ((shop: Shop, wc: WebContents, label: string) => void) | undefined {
  const only = d.env.SHOPDESK_CHAT_PROBE;
  if (d.packaged || !only) return undefined;
  const capture = (d.open ?? ((dir) => openCaptureFile(dir, 'chat-probe-')))(d.dir);
  d.info(`chat probe on for ${only}: ${capture.file}`);
  return (shop, wc, label) => {
    if (shop.displayName !== only) return;
    attachChatProbe(wc as unknown as ProbeTarget, `${shop.displayName}/${label}`, capture.write, { marker: d.env.SHOPDESK_CHAT_PROBE_MARK, match: d.env.SHOPDESK_CHAT_PROBE_MATCH });
    if (label === 'sender' && d.env.SHOPDESK_CHAT_PROBE_SHOTS) snapshotSender(wc, d.dir);
  };
}

/**
 * Dev only: a PNG of the hidden sender page every 2 s (the latest 30 kept), so a failed chat-box send
 * can be seen. Electron's own capturePage, never a debugger. Captures are git-ignored.
 */
function snapshotSender(wc: WebContents, dir: string): void {
  let n = 0;
  const timer = setInterval(() => {
    if (wc.isDestroyed()) return clearInterval(timer);
    void wc
      .capturePage()
      .then((img) => writeFileSync(path.join(dir, `sender-${String(n++ % 30).padStart(2, '0')}.png`), img.toPNG()))
      .catch(() => {});
  }, 2000);
}

/** Runs every hook that's on, for ElectronViewHost's single onShopWebContents callback. */
export function combineHooks<A extends unknown[]>(...hooks: (((...a: A) => void) | undefined)[]): ((...a: A) => void) | undefined {
  const on = hooks.filter((h): h is (...a: A) => void => Boolean(h));
  return on.length ? (...a: A) => on.forEach((h) => h(...a)) : undefined;
}
