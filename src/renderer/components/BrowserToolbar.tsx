import { useEffect, useState, type ReactNode } from 'react';
import type { NavCommand, NavState } from '../../core/browser';
import { vi } from '../i18n/vi';

interface Props {
  state: NavState | null;
  /** May reject (e.g. main refused the address). */
  onCommand: (cmd: NavCommand) => void | Promise<void>;
  /** Right-aligned overlay (e.g. toolbar toast strip) rendered without shifting layout bounds. */
  overlay?: ReactNode;
}

const btn = 'flex h-9 w-9 items-center justify-center rounded-[9px] text-ink hover:bg-line-soft disabled:opacity-30 disabled:hover:bg-transparent';

const PATHS = {
  back: 'M15 18l-6-6 6-6',
  forward: 'M9 18l6-6-6-6',
  stop: 'M6 6l12 12M18 6 6 18',
  reload: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  home: 'M4 11l8-7 8 7M6 10v10h12V10',
};
function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/** Back / forward / reload / home and the address of the visible shop's Seller Center. */
export function BrowserToolbar({ state, onCommand, overlay }: Props) {
  const url = state?.url ?? '';
  const [text, setText] = useState(url);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!editing) setText(url);
  }, [url, editing]);

  const go = async () => {
    setError(false);
    try {
      await onCommand({ kind: 'go', url: text });
      setEditing(false);
    } catch {
      setError(true);
      setEditing(false);
      setText(url);
    }
  };

  return (
    <div data-testid="browser-toolbar" className="relative flex h-[52px] shrink-0 items-center gap-1 overflow-hidden border-b border-line bg-paper px-3">
      <button data-testid="nav-back" aria-label={vi.browser.back} title={vi.browser.back} className={btn} disabled={!state?.canGoBack} onClick={() => void onCommand({ kind: 'back' })}>
        <Icon d={PATHS.back} />
      </button>
      <button data-testid="nav-forward" aria-label={vi.browser.forward} title={vi.browser.forward} className={btn} disabled={!state?.canGoForward} onClick={() => void onCommand({ kind: 'forward' })}>
        <Icon d={PATHS.forward} />
      </button>
      {state?.loading ? (
        <button data-testid="nav-stop" aria-label={vi.browser.stop} title={vi.browser.stop} className={btn} onClick={() => void onCommand({ kind: 'stop' })}>
          <Icon d={PATHS.stop} />
        </button>
      ) : (
        <button data-testid="nav-reload" aria-label={vi.browser.reload} title={vi.browser.reload} className={btn} disabled={!state} onClick={() => void onCommand({ kind: 'reload' })}>
          <Icon d={PATHS.reload} />
        </button>
      )}
      <button data-testid="nav-home" aria-label={vi.browser.home} title={vi.browser.home} className={btn} disabled={!state} onClick={() => void onCommand({ kind: 'home' })}>
        <Icon d={PATHS.home} />
      </button>
      <input
        data-testid="nav-address"
        aria-label={vi.browser.address}
        value={text}
        spellCheck={false}
        onFocus={(e) => {
          setEditing(true);
          e.target.select?.();
        }}
        onBlur={() => {
          setEditing(false);
          setText(url);
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) void go();
          if (e.key === 'Escape') (e.target as HTMLInputElement).blur();
        }}
        className="mx-1.5 h-9 min-w-0 flex-1 rounded-[9px] border border-transparent bg-line-soft px-3 font-mono text-[13px] text-ink-soft focus:border-control focus:bg-white"
      />
      {error && (
        <span role="alert" className="text-[13px] font-semibold text-lacquer">
          {vi.browser.badAddress}
        </span>
      )}
      {overlay}
    </div>
  );
}
