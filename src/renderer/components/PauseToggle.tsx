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
    <div className="flex flex-col gap-1.5">
      {paused && (
        <span role="status" className="flex items-center gap-2 pl-1.5 text-[13px] font-semibold text-turmeric-bright">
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
        className={`${paused ? 'btn-claude' : 'btn border border-rail-line/70 bg-ink-soft text-paper hover:border-rail-muted'} w-full text-sm`}
      >
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill={paused ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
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
