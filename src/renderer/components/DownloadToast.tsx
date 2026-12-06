import { useEffect, useState } from 'react';
import type { AppEvent } from '../../core/events';
import { vi } from '../i18n/vi';

type Done = Extract<AppEvent, { type: 'download.done' }>;
const SHOW_MS = 8000;

/**
 * Notice for the latest finished download. Docked over the bottom of the shop rail: the shop's
 * native view draws above all HTML, so anything over the content area would be hidden.
 */
export function DownloadToast() {
  const [last, setLast] = useState<Done | null>(null);

  useEffect(() => window.shopdesk.onEvent((e) => e.type === 'download.done' && setLast(e)), []);
  useEffect(() => {
    if (!last) return;
    const t = setTimeout(() => setLast(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [last]);

  if (!last) return null;
  const ok = last.state === 'completed';
  return (
    <div role="status" data-testid="download-toast" className="fixed bottom-20 left-3 z-50 flex w-[208px] flex-wrap items-center gap-2 rounded-xl bg-paper px-3 py-2.5 text-[13px] text-ink shadow-[0_12px_32px_rgba(0,0,0,0.35)]">
      <span className="min-w-0 flex-1 break-words">{ok ? vi.browser.downloaded(last.filename) : vi.browser.downloadFailed(last.filename)}</span>
      {ok && (
        <button data-testid="download-show" onClick={() => void window.shopdesk.browser.showInFolder(last.downloadId)} className="shrink-0 font-bold text-jade hover:text-jade-deep">
          {vi.browser.showInFolder}
        </button>
      )}
      <button aria-label={vi.browser.close} onClick={() => setLast(null)} className="shrink-0 px-1 text-muted hover:text-ink">
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  );
}
