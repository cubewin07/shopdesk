import path from 'node:path';

/**
 * Where ShopDesk keeps its data, or null for Electron's default (`ShopDesk`, the real shops).
 * Development gets its own folder: packaged builds encrypt the shop cookies and that is one-way, so
 * `pnpm start` on the same data could cost every shop its login.
 */
export function dataFolder(o: { appData: string; packaged: boolean; override: string | undefined }): string | null {
  if (o.override) return o.override;
  return o.packaged ? null : path.join(o.appData, 'ShopDesk Dev');
}
