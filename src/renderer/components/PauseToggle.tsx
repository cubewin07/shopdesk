import { useEffect, useState } from 'react';
import { vi } from '../i18n/vi';

/** Global "Tạm dừng Claude" kill switch (spec §6.4): while paused, Claude's send tools return `paused`. */
export function PauseToggle() {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    void window.shopdesk.claude.paused().then(setPaused);
    return window.shopdesk.onEvent((e) => {
      if (e.type === 'claude.paused') setPaused(e.paused);
    });
  }, []);
  return (
    <div className="ml-auto flex items-center gap-3 py-2">
      {paused && (
        <span role="status" className="flex items-center gap-2 text-[13.5px] font-semibold text-lacquer">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-lacquer" />
          {vi.pause.paused}
        </span>
      )}
      <button data-testid="pause-toggle" onClick={() => void window.shopdesk.claude.setPaused(!paused)} className={paused ? 'btn-claude' : 'btn-secondary'}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill={paused ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          {paused ? <path d="M7 5v14l12-7z" /> : <path d="M8 5v14M16 5v14" />}
        </svg>
        {paused ? vi.pause.resume : vi.pause.pause}
      </button>
    </div>
  );
}
