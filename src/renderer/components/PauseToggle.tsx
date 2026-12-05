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
    <button
      data-testid="pause-toggle"
      onClick={() => void window.shopdesk.claude.setPaused(!paused)}
      className={`mb-1.5 ml-auto rounded px-3 py-1 text-sm font-medium ${paused ? 'bg-green-600 text-white' : 'border border-gray-300 text-gray-700 hover:bg-gray-50'}`}
    >
      {paused ? vi.pause.resume : vi.pause.pause}
    </button>
  );
}
