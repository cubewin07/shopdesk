import { useEffect, useState } from 'react';
import type { NavCommand, NavState } from '../../core/browser';
import { vi } from '../i18n/vi';

interface Props {
  state: NavState | null;
  /** May reject (e.g. main refused the address). */
  onCommand: (cmd: NavCommand) => void | Promise<void>;
}

const btn = 'h-8 w-8 rounded text-base text-gray-700 hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent';

/** Back / forward / reload / home and the address of the visible shop's Seller Center. */
export function BrowserToolbar({ state, onCommand }: Props) {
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
    <div data-testid="browser-toolbar" className="flex h-10 shrink-0 items-center gap-1 border-b border-gray-200 bg-gray-50 px-2">
      <button data-testid="nav-back" aria-label={vi.browser.back} title={vi.browser.back} className={btn} disabled={!state?.canGoBack} onClick={() => void onCommand({ kind: 'back' })}>
        ←
      </button>
      <button data-testid="nav-forward" aria-label={vi.browser.forward} title={vi.browser.forward} className={btn} disabled={!state?.canGoForward} onClick={() => void onCommand({ kind: 'forward' })}>
        →
      </button>
      {state?.loading ? (
        <button data-testid="nav-stop" aria-label={vi.browser.stop} title={vi.browser.stop} className={btn} onClick={() => void onCommand({ kind: 'stop' })}>
          ✕
        </button>
      ) : (
        <button data-testid="nav-reload" aria-label={vi.browser.reload} title={vi.browser.reload} className={btn} disabled={!state} onClick={() => void onCommand({ kind: 'reload' })}>
          ⟳
        </button>
      )}
      <button data-testid="nav-home" aria-label={vi.browser.home} title={vi.browser.home} className={btn} disabled={!state} onClick={() => void onCommand({ kind: 'home' })}>
        ⌂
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
        className="mx-1 h-7 min-w-0 flex-1 rounded border border-gray-300 bg-white px-2 text-xs text-gray-700"
      />
      {error && (
        <span role="alert" className="text-xs text-red-600">
          {vi.browser.badAddress}
        </span>
      )}
    </div>
  );
}
