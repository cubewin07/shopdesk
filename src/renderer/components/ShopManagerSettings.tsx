import { useEffect, useState } from 'react';
import type { ShopManagerStatus } from '../../shared/ipc';
import { vi } from '../i18n/vi';

const t = vi.shopManager;

function statusLine(s: ShopManagerStatus): { text: string; ok: boolean } {
  if (!s.enabled && !s.readOnly) return { text: t.off, ok: false };
  if (!s.hasToken) return { text: t.noToken, ok: false };
  if (!s.connected) return { text: t.unreachable, ok: false };
  if (s.readOnly) return { text: t.readOnly, ok: true };
  if (s.dryRun) return { text: t.dryRun, ok: true };
  return s.autoShops === 0 ? { text: t.approveAll, ok: true } : { text: t.live(s.autoShops), ok: false };
}

/** Settings → AutoShopee ShopManager: is the Shopee/TikTok engine reachable, and does anything reach buyers yet. */
export function ShopManagerSettings() {
  const [status, setStatus] = useState<ShopManagerStatus | null>(null);

  useEffect(() => {
    void window.shopdesk.shopManager.status().then(setStatus);
  }, []);
  if (!status) return null;

  const line = statusLine(status);
  return (
    <section className="card p-6">
      <h2 className="section-title mb-2">{t.title}</h2>
      <p data-testid="shopmanager-status" className={`mb-2 text-sm font-semibold ${line.ok ? 'text-jade-deep' : 'text-lacquer'}`}>
        {line.text}
      </p>
      <p data-testid="shopmanager-shops" className="mb-1 text-sm text-ink">
        {(status.readOnly ? t.readOnlyShops : t.shops)(status.shops)}
      </p>
      <p className="text-sm text-muted">{status.readOnly ? t.readOnlyHelp : t.help}</p>
    </section>
  );
}
