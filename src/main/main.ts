import { app, BrowserWindow, ipcMain, safeStorage } from 'electron';
import path from 'node:path';
import { AuditLog } from '../core/audit';
import { EventBus } from '../core/events';
import { openDb } from '../core/store/db';
import { ShopsRepo } from '../core/store/shops-repo';
import { registerIpc } from './ipc';
import { SafeStorageSecretStore } from './secrets-safe-storage';
import { ElectronViewHost } from './shops/electron-view-host';
import { ShopManager } from './shops/shop-manager';
import { chromeUserAgent } from './shops/user-agent';

let manager: ShopManager | null = null;
let viewHost: ElectronViewHost | null = null;

const createWindow = () => {
  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    title: 'ShopDesk',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }
  return mainWindow;
};

// Proxy authentication: answer only for the shop whose partition asked (spec §6.1).
app.on('login', (event, webContents, _details, authInfo, callback) => {
  if (!authInfo.isProxy || !webContents || !viewHost || !manager) return;
  const partition = viewHost.partitionOf(webContents);
  const creds = partition ? manager.proxyCredentialsFor(partition) : null;
  if (!creds) return;
  event.preventDefault();
  callback(creds.username, creds.password);
});

app.whenReady().then(async () => {
  const db = openDb(path.join(app.getPath('userData'), 'shopdesk.sqlite'));
  const bus = new EventBus();
  const window = createWindow();
  viewHost = new ElectronViewHost(window);
  manager = new ShopManager({
    repo: new ShopsRepo(db),
    bus,
    audit: new AuditLog(db),
    secrets: new SafeStorageSecretStore(db, safeStorage),
    views: viewHost,
    userAgent: chromeUserAgent(app.userAgentFallback, app.getName()),
  });
  registerIpc(ipcMain, manager, bus, {
    send: (channel, payload) => {
      if (!window.isDestroyed()) window.webContents.send(channel, payload);
    },
    setContentBounds: (b) => viewHost?.setContentBounds(b),
  });
  await manager.start();
});

app.on('window-all-closed', () => {
  app.quit();
});
