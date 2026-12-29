import { BrowserWindow } from 'electron';

/** Prints a page ShopDesk wrote itself. Nobody sees its window; nothing in it can run, load or open anything. */
export async function printPdf(page: string): Promise<Uint8Array> {
  // A partition without `persist:` lives in memory only, apart from the app's and every shop's.
  const win = new BrowserWindow({ show: false, width: 794, height: 1123, webPreferences: { partition: 'print', javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await win.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(page, 'utf8').toString('base64')}`);
    return await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true });
  } finally {
    win.destroy();
  }
}
