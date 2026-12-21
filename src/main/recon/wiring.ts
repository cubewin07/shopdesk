import type { WebContents } from 'electron';
import type { Shop } from '../../core/domain';
import { attachRecorder, openCaptureFile, type Line, type RecordedTarget } from './recorder';

/**
 * The recon recorder's hook for ElectronViewHost (Phase 8). Dev only: never in a packaged app, and
 * only when SHOPDESK_RECON_DIR is set. SHOPDESK_RECON_SHOP limits it to one shop by display name.
 */
export function reconHook(d: {
  env: Record<string, string | undefined>;
  packaged: boolean;
  open?: (dir: string) => { file: string; write: (line: Line) => void };
  info: (msg: string) => void;
}): ((shop: Shop, wc: WebContents, label: string) => void) | undefined {
  const dir = d.env.SHOPDESK_RECON_DIR;
  if (d.packaged || !dir) return undefined;
  const only = d.env.SHOPDESK_RECON_SHOP;
  const capture = (d.open ?? openCaptureFile)(dir);
  d.info(`recon recorder on${only ? ` for ${only}` : ''}: ${capture.file}`);
  return (shop, wc, label) => {
    if (only && shop.displayName !== only) return;
    attachRecorder(wc as unknown as RecordedTarget, `${shop.displayName}/${label}`, capture.write);
  };
}
