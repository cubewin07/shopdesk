import { app, BrowserWindow, ipcMain, powerSaveBlocker, safeStorage } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { lockToAppUrl } from './app-window';
import { AuditLog } from '../core/audit';
import { EventBus } from '../core/events';
import { openDb } from '../core/store/db';
import { ShopsRepo } from '../core/store/shops-repo';
import { registerIpc } from './ipc';
import { createLogger } from './logger';
import { SafeStorageSecretStore } from './secrets-safe-storage';
import { ElectronViewHost } from './shops/electron-view-host';
import { ShopManager } from './shops/shop-manager';
import { chromeUserAgent } from './shops/user-agent';

// Tests and multiple profiles can point ShopDesk at a separate data folder.
if (process.env.SHOPDESK_USER_DATA) app.setPath('userData', process.env.SHOPDESK_USER_DATA);

// One ShopDesk per data folder: a second launch focuses the first window and does nothing else
// (it must not open the database or load shop sessions a second time).
const isPrimaryInstance = app.requestSingleInstanceLock();
if (!isPrimaryInstance) app.quit();
app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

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
    lockToAppUrl(mainWindow.webContents, MAIN_WINDOW_VITE_DEV_SERVER_URL);
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    const file = path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`);
    lockToAppUrl(mainWindow.webContents, pathToFileURL(file).href);
    mainWindow.loadFile(file);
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
  if (!isPrimaryInstance) return;
  const log = createLogger(app.getPath('userData'));
  log.info({ version: app.getVersion() }, 'ShopDesk starting');
  // The host must keep receiving messages: never let macOS suspend the app (spec §6.9).
  powerSaveBlocker.start('prevent-app-suspension');
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true });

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
