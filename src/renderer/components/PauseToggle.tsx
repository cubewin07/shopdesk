import { useEffect, useState } from 'react';
import { vi } from '../i18n/vi';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useToast } from './ui/Toast';

/** Global "Tạm dừng Claude" kill switch (spec §6.4): while paused, Claude's send tools return `paused`. */
export function PauseToggle() {
  const toast = useToast();
  const [paused, setPaused] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [resuming, setResuming] = useState(false);

  useEffect(() => {
    void window.shopdesk.claude.paused().then(setPaused);
    return window.shopdesk.onEvent((e) => {
      if (e.type === 'claude.paused') setPaused(e.paused);
    });
  }, []);

  async function resume() {
    if (resuming) return;
    setResuming(true);
    try {
      await window.shopdesk.claude.setPaused(false);
      toast.show({ tone: 'success', title: vi.pause.resumedToast });
    } finally {
      setResuming(false);
    }
  }

  return (
    <div className="ml-auto flex items-center gap-3 py-2">
      {paused && (
        <span role="status" className="flex items-center gap-2 text-[13.5px] font-semibold text-lacquer">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-lacquer" />
          <span className="max-xl:sr-only">{vi.pause.paused}</span>
        </span>
      )}
      <button
        type="button"
        data-testid="pause-toggle"
        disabled={resuming}
        onClick={() => {
          if (paused) {
            void resume();
          } else {
            setConfirming(true);
          }
        }}
        aria-label={paused ? vi.pause.resume : vi.pause.pause}
        className={`${paused ? 'btn-claude' : 'btn-secondary'} max-xl:text-sm`}
      >
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill={paused ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          {paused ? <path d="M7 5v14l12-7z" /> : <path d="M8 5v14M16 5v14" />}
        </svg>
        <span className="max-xl:hidden">{paused ? vi.pause.resume : vi.pause.pause}</span>
        <span aria-hidden="true" className="xl:hidden">
          {paused ? vi.pause.resumeShort : vi.pause.pauseShort}
        </span>
      </button>

      <ConfirmDialog
        open={confirming}
        tone="neutral"
        title={vi.pause.confirmTitle}
        body={vi.pause.confirmBody}
        confirmLabel={vi.pause.confirmAction}
        cancelLabel={vi.pause.cancel}
        confirmTestId="confirm-pause"
        onConfirm={async () => {
          await window.shopdesk.claude.setPaused(true);
          toast.show({ tone: 'info', title: vi.pause.pausedToast });
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}
