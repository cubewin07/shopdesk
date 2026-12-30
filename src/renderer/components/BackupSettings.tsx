import { useEffect, useState } from 'react';
import type { BackupState } from '../../shared/backup';
import { vi } from '../i18n/vi';

const t = vi.backup;
const when = (iso: string): string => new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Cài đặt → Sao lưu: where the daily copy goes, when the last one was made, and one right now (#38). */
export function BackupSettings() {
  const [state, setState] = useState<BackupState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void window.shopdesk.backup.state().then(setState), []);
  if (!state) return null;
  const act = (what: () => Promise<BackupState>) => {
    setBusy(true);
    void what()
      .then(setState, () => setState({ ...state, failed: true }))
      .finally(() => setBusy(false));
  };
  return (
    <section data-testid="backup-settings" className="card p-6">
      <h2 className="section-title mb-2">{t.title}</h2>
      <p className="mb-3 text-sm leading-relaxed text-muted">{t.intro}</p>
      <p className="text-sm text-ink [overflow-wrap:anywhere]">{state.folder ? t.folder(state.folder) : t.noFolder}</p>
      {state.failed ? (
        <p role="alert" className="mt-1 text-sm font-semibold text-lacquer">
          {t.failed}
        </p>
      ) : (
        state.last && <p className={`mt-1 text-sm font-semibold ${state.last.elsewhere ? 'text-turmeric' : 'text-jade-deep'}`}>{(state.last.elsewhere ? t.elsewhere : t.last)(when(state.last.at))}</p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" data-testid="backup-now" className="btn-primary" disabled={busy} onClick={() => act(window.shopdesk.backup.now)}>
          {busy ? t.running : t.now}
        </button>
        <button type="button" data-testid="backup-choose" className="btn-secondary" disabled={busy} onClick={() => act(window.shopdesk.backup.choose)}>
          {t.choose}
        </button>
        {state.last && (
          <button type="button" className="btn-secondary" onClick={() => void window.shopdesk.backup.show()}>
            {t.show}
          </button>
        )}
      </div>
    </section>
  );
}
