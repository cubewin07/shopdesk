import { useEffect, useRef } from 'react';
import { vi } from '../i18n/vi';
import { useToast } from './ui/Toast';

const SHOW_MS = 8000;

/** Forwards `download.done` events into the shared toast system. */
export function DownloadToast() {
  const { show, dismiss } = useToast();
  const lastToastIdRef = useRef<string | null>(null);

  useEffect(() => {
    return window.shopdesk.onEvent((e) => {
      if (e.type !== 'download.done') return;
      if (lastToastIdRef.current) {
        dismiss(lastToastIdRef.current);
      }
      const ok = e.state === 'completed';
      lastToastIdRef.current = show({
        tone: ok ? 'success' : 'error',
        title: ok ? vi.browser.downloaded(e.filename) : vi.browser.downloadFailed(e.filename),
        durationMs: SHOW_MS,
        testId: 'download-toast',
        ...(ok
          ? {
              action: e.filename.toLowerCase().endsWith('.pdf')
                ? { label: vi.browser.openPdf, onClick: () => void window.shopdesk.browser.openPdf(e.downloadId), testId: 'download-print' }
                : { label: vi.browser.showInFolder, onClick: () => void window.shopdesk.browser.showInFolder(e.downloadId), testId: 'download-show' },
            }
          : {}),
      });
    });
  }, [show, dismiss]);

  return null;
}
