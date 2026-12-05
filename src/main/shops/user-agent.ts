/** A normal Chrome user agent: drop the `Electron/x` and `<appName>/x` tokens Electron adds. */
export function chromeUserAgent(electronUA: string, appName: string): string {
  const escaped = appName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return electronUA
    .replace(/\sElectron\/\S+/g, '')
    .replace(new RegExp(`\\s${escaped}\\/\\S+`, 'gi'), '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
