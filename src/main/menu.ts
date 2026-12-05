import type { MenuItemConstructorOptions } from 'electron';

export interface MenuHandlers {
  print(): void;
  back(): void;
  forward(): void;
  reloadShop(): void;
  /** Close the focused pop-up; does nothing for the main window (closing it quits ShopDesk). */
  closePopup(): void;
}

/**
 * The macOS menu bar. Without an Edit menu, copy and paste don't work in any page. ⌘R reloads the
 * shop page, never the app's own UI (that would drop unsent replies in the composer).
 */
export function appMenuTemplate(h: MenuHandlers, opts: { devTools?: boolean } = {}): MenuItemConstructorOptions[] {
  return [
    { role: 'appMenu' },
    {
      label: 'Sửa',
      submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }],
    },
    {
      label: 'Trang',
      submenu: [
        { label: 'In trang…', accelerator: 'CmdOrCtrl+P', click: () => h.print() },
        { type: 'separator' },
        { label: 'Quay lại', accelerator: 'CmdOrCtrl+[', click: () => h.back() },
        { label: 'Tiến tới', accelerator: 'CmdOrCtrl+]', click: () => h.forward() },
        { label: 'Tải lại trang shop', accelerator: 'CmdOrCtrl+R', click: () => h.reloadShop() },
        { label: 'Đóng cửa sổ phụ', accelerator: 'CmdOrCtrl+W', click: () => h.closePopup() },
        ...(opts.devTools ? [{ type: 'separator' as const }, { role: 'toggleDevTools' as const }] : []),
      ],
    },
    { role: 'windowMenu' },
  ];
}
