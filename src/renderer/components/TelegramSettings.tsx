import { useCallback, useEffect, useState } from 'react';
import type { TelegramStatus } from '../../shared/ipc';
import { vi } from '../i18n/vi';

const t = vi.telegram;

function statusText(s: TelegramStatus): string {
  if (s.state === 'running') return t.state.running(s.botUsername ?? '');
  if (s.state === 'error') return t.errors[s.error ?? 'telegram_error'] ?? t.errors.telegram_error!;
  return s.state === 'starting' ? t.state.starting : t.state.off;
}

/** Settings → Telegram: bot token (write-only), pairing the owner's phone, test message (spec §6.7, §6.8). */
export function TelegramSettings() {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);

  const refresh = useCallback(async () => setStatus(await window.shopdesk.telegram.status()), []);
  useEffect(() => {
    void refresh();
    return window.shopdesk.onEvent((e) => {
      if (e.type === 'telegram.changed') void refresh();
    });
  }, [refresh]);
  if (!status) return null;

  const save = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await window.shopdesk.telegram.setToken(token.trim());
      setToken('');
    } catch {
      setNotice(t.saveFailed);
    } finally {
      setSaving(false);
      await refresh();
    }
  };
  const pair = async () => setCode((await window.shopdesk.telegram.pairingCode()).code);
  const test = async () => {
    const r = await window.shopdesk.telegram.sendTest();
    setNotice(r.error ? (t.errors[r.error] ?? r.error) : t.testSent(r.sent));
  };
  const remove = async (chatId: string, name: string) => {
    if (!window.confirm(t.removeConfirm(name))) return;
    await window.shopdesk.telegram.removeChat(chatId);
    await refresh();
  };
  const clear = async () => {
    if (!window.confirm(t.clearConfirm)) return;
    await window.shopdesk.telegram.clearToken();
    setCode(null);
    await refresh();
  };

  const running = status.state === 'running';
  return (
    <section className="mt-8 max-w-3xl">
      <h2 className="mb-2 text-base font-semibold">{t.title}</h2>
      <p className="mb-2 text-sm text-gray-600">{t.intro}</p>
      <p data-testid="tg-status" className={`mb-3 text-sm ${running ? 'text-green-700' : status.state === 'error' ? 'text-red-700' : 'text-gray-600'}`}>
        {statusText(status)}
      </p>
      <ol className="mb-3 text-sm text-gray-600">
        {t.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <div className="mb-3 flex gap-2 text-sm">
        <label className="sr-only" htmlFor="tg-token">
          {t.tokenLabel}
        </label>
        <input
          id="tg-token"
          data-testid="tg-token"
          type="password"
          autoComplete="off"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={t.tokenPlaceholder}
          className="w-96 rounded border border-gray-300 px-2 py-1"
        />
        <button data-testid="tg-save" disabled={!token.trim() || saving} onClick={() => void save()} className="rounded bg-orange-600 px-3 py-1 font-semibold text-white disabled:opacity-50">
          {saving ? t.saving : t.save}
        </button>
      </div>
      {notice && <p className="mb-2 text-sm text-gray-700">{notice}</p>}
      {running && (
        <div className="mb-3 text-sm">
          <button data-testid="tg-pair" onClick={() => void pair()} className="rounded border border-gray-300 px-3 py-1 hover:bg-gray-50">
            {t.pair}
          </button>
          {code && (
            <p data-testid="tg-code" className="mt-2 rounded bg-gray-100 px-3 py-2">
              <span className="mr-2 font-mono text-lg font-bold tracking-widest">{code}</span>
              {t.pairHelp(status.botUsername ?? '', code)}
            </p>
          )}
        </div>
      )}
      <h3 className="mb-1 text-sm font-semibold">{t.chats}</h3>
      {status.chats.length === 0 ? (
        <p className="mb-3 text-sm text-gray-500">{t.noChats}</p>
      ) : (
        <ul className="mb-3 text-sm">
          {status.chats.map((c) => (
            <li key={c.chatId} data-testid={`tg-chat-${c.chatId}`} className="flex items-center gap-3 py-1">
              <span>📱 {c.name}</span>
              <button data-testid={`tg-remove-${c.chatId}`} onClick={() => void remove(c.chatId, c.name)} className="text-red-600 hover:underline">
                {t.remove}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2 text-sm">
        <button data-testid="tg-test" disabled={!running || status.chats.length === 0} onClick={() => void test()} className="rounded border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-50">
          {t.sendTest}
        </button>
        {status.configured && (
          <button data-testid="tg-clear" onClick={() => void clear()} className="rounded border border-red-300 px-3 py-1 text-red-700 hover:bg-red-50">
            {t.clear}
          </button>
        )}
      </div>
    </section>
  );
}
