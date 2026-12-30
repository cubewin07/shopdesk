import { areaChannel, areaMethods, type AreaHandlers, type AreaName } from '../shared/areas';
import type { IpcMainLike } from './ipc';

/** Answers an area's calls from the app's own window. Each handler checks its own arguments. */
export function handleArea<A extends AreaName>(ipc: IpcMainLike, area: A, api: AreaHandlers<A>): void {
  for (const m of areaMethods(area)) ipc.handle(areaChannel(area, m), (_e, ...args) => api[m](...args));
}
