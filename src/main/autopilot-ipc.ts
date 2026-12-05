import { z } from 'zod';
import { CHANNELS } from '../shared/ipc';
import type { AutopilotHost } from './autopilot-host';
import type { IpcMainLike } from './ipc';

const Key = z.string().max(500);
const ShopId = z.string().min(1).max(200);
const Holder = z.enum(['mcp', 'autopilot']);

/** Settings → Tự động. The key goes in and is never sent back; results carry codes only. */
export function registerAutopilotIpc(ipc: IpcMainLike, host: AutopilotHost): void {
  ipc.handle(CHANNELS.autopilotStatus, () => host.status());
  ipc.handle(CHANNELS.autopilotSetKey, (_e, key) => host.setKey(Key.parse(key)));
  ipc.handle(CHANNELS.autopilotClearKey, () => host.clearKey());
  ipc.handle(CHANNELS.autopilotSetEnabled, (_e, on) => host.setEnabled(z.boolean().parse(on)));
  ipc.handle(CHANNELS.autopilotSetModel, (_e, model) => host.setModel(z.string().max(50).parse(model)));
  ipc.handle(CHANNELS.autopilotSetDuty, (_e, shopId, holder) => host.setDuty(ShopId.parse(shopId), Holder.parse(holder)));
}
