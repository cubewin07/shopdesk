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
    <div role="status" data-testid="download-toast" className="fixed bottom-16 left-2 z-50 flex w-52 flex-wrap items-center gap-2 rounded-lg bg-gray-900 px-3 py-2 text-xs text-white shadow-lg">
      <span className="min-w-0 flex-1 break-words">{ok ? vi.browser.downloaded(last.filename) : vi.browser.downloadFailed(last.filename)}</span>
      {ok && (
        <button data-testid="download-show" onClick={() => void window.shopdesk.browser.showInFolder(last.downloadId)} className="shrink-0 font-semibold text-orange-300 hover:text-orange-200">
          {vi.browser.showInFolder}
        </button>
      )}
      <button aria-label={vi.browser.close} onClick={() => setLast(null)} className="shrink-0 text-gray-400 hover:text-white">
        ✕
      </button>
    </div>
  );
}
