import { useEffect, useState } from 'react';
import { vi } from '../i18n/vi';
import { RAIL_ROW } from './rail-row';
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
    <div className="flex flex-col gap-1.5">
      {paused && (
        <span role="status" className="flex items-center gap-2 pl-3 text-note font-semibold text-turmeric">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-turmeric-bright" />
          {vi.pause.paused}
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
        className={paused ? 'btn-claude w-full text-sm' : `${RAIL_ROW} text-jade-deep hover:bg-table-deep`}
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill={paused ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          {paused ? <path d="M7 5v14l12-7z" /> : <path d="M8 5v14M16 5v14" />}
        </svg>
        {paused ? vi.pause.resume : vi.pause.pause}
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
