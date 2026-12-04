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
  inbox: {
    list: (filter) => ipcRenderer.invoke(CHANNELS.inboxList, filter),
    messages: (conversationId) => ipcRenderer.invoke(CHANNELS.inboxMessages, conversationId),
    markRead: (conversationId) => ipcRenderer.invoke(CHANNELS.inboxMarkRead, conversationId),
    send: (req) => ipcRenderer.invoke(CHANNELS.inboxSend, req),
  },
  dev: {
    simulateBuyerMessage: (shopId, text, conversationId) => ipcRenderer.invoke(CHANNELS.devSimulateBuyer, shopId, text, conversationId),
    simulateOrderUpdate: (shopId, platformOrderId, status) => ipcRenderer.invoke(CHANNELS.devSimulateOrderUpdate, shopId, platformOrderId, status),
  },
  orders: {
    list: (filter) => ipcRenderer.invoke(CHANNELS.ordersList, filter),
    forConversation: (conversationId) => ipcRenderer.invoke(CHANNELS.ordersForConversation, conversationId),
  },
  products: {
    search: (q) => ipcRenderer.invoke(CHANNELS.productsSearch, q),
  },
  browser: {
    navigate: (shopId, cmd) => ipcRenderer.invoke(CHANNELS.browserNavigate, shopId, cmd),
    state: (shopId) => ipcRenderer.invoke(CHANNELS.browserState, shopId),
    showInFolder: (downloadId) => ipcRenderer.invoke(CHANNELS.browserShowInFolder, downloadId),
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
