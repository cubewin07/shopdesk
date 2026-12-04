import { contextBridge, ipcRenderer } from 'electron';
import type { AppEvent } from '../core/events';
import { CHANNELS, type ShopDeskApi } from '../shared/ipc';

const api: ShopDeskApi = {
  shops: {
    list: () => ipcRenderer.invoke(CHANNELS.shopsList),
    add: (input) => ipcRenderer.invoke(CHANNELS.shopsAdd, input),
    remove: (id, deleteData) => ipcRenderer.invoke(CHANNELS.shopsRemove, id, deleteData),
    show: (id) => ipcRenderer.invoke(CHANNELS.shopsShow, id),
    setMode: (id, mode) => ipcRenderer.invoke(CHANNELS.shopsSetMode, id, mode),
  },
  layout: {
    setContentBounds: (bounds) => ipcRenderer.send(CHANNELS.layoutBounds, bounds),
  },
  onEvent: (fn) => {
    const listener = (_e: unknown, payload: AppEvent) => fn(payload);
    ipcRenderer.on(CHANNELS.events, listener);
    return () => ipcRenderer.removeListener(CHANNELS.events, listener);
  },
};

contextBridge.exposeInMainWorld('shopdesk', api);
