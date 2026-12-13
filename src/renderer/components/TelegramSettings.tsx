import { useCallback, useEffect, useState } from 'react';
import type { TelegramStatus } from '../../shared/ipc';
import { vi } from '../i18n/vi';
import { ConfirmDialog } from './ui/ConfirmDialog';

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
  const [confirming, setConfirming] = useState<{ body: string; run: () => Promise<void> } | null>(null);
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
  const remove = async (chatId: string) => {
    await window.shopdesk.telegram.removeChat(chatId);
    await refresh();
  };
  const clear = async () => {
    await window.shopdesk.telegram.clearToken();
    setCode(null);
    await refresh();
  };

  const running = status.state === 'running';
  return (
    <section className="card p-6">
      <h2 className="section-title mb-2">{t.title}</h2>
      <p className="mb-2 text-sm text-muted">{t.intro}</p>
      <p data-testid="tg-status" className={`mb-3 text-sm ${running ? 'text-jade-deep' : status.state === 'error' ? 'text-lacquer' : 'text-muted'}`}>
        {statusText(status)}
      </p>
      <ol className="mb-3 text-sm text-muted">
        {t.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <div className="mb-3 flex flex-wrap gap-2">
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
          className="field w-96 max-w-full"
        />
        <button data-testid="tg-save" disabled={!token.trim() || saving} onClick={() => void save()} className="btn-primary">
          {saving ? t.saving : t.save}
        </button>
      </div>
      {notice && <p className="mb-2 text-sm text-ink">{notice}</p>}
      {running && (
        <div className="mb-3 text-sm">
          <button data-testid="tg-pair" onClick={() => void pair()} className="btn-secondary">
            {t.pair}
          </button>
          {code && (
            <p data-testid="tg-code" className="mt-2 rounded-xl bg-line-soft px-4 py-3">
              <span className="mr-2 font-mono text-lg font-bold tracking-widest">{code}</span>
              {t.pairHelp(status.botUsername ?? '', code)}
            </p>
          )}
        </div>
      )}
      <h3 className="mb-1 text-sm font-semibold">{t.chats}</h3>
      {status.chats.length === 0 ? (
        <p className="mb-3 text-sm text-muted">{t.noChats}</p>
      ) : (
        <ul className="mb-3 text-sm">
          {status.chats.map((c) => (
            <li key={c.chatId} data-testid={`tg-chat-${c.chatId}`} className="flex items-center gap-3 py-1">
              <span className="font-semibold">{c.name}</span>
              <button data-testid={`tg-remove-${c.chatId}`} onClick={() => setConfirming({ body: t.removeConfirm(c.name), run: () => remove(c.chatId) })} className="text-lacquer hover:underline">
                {t.remove}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button data-testid="tg-test" disabled={!running || status.chats.length === 0} onClick={() => void test()} className="btn-secondary">
          {t.sendTest}
        </button>
        {status.configured && (
          <button data-testid="tg-clear" onClick={() => setConfirming({ body: t.clearConfirm, run: clear })} className="btn-secondary text-lacquer">
            {t.clear}
          </button>
        )}
      </div>
      <ConfirmDialog
        open={confirming !== null}
        tone="danger"
        title={t.title}
        body={confirming?.body ?? ''}
        confirmLabel={t.confirm}
        cancelLabel={vi.approvals.cancel}
        confirmTestId="tg-confirm"
        onConfirm={async () => {
          await confirming?.run();
        }}
        onClose={() => setConfirming(null)}
      />
    </section>
  );
}
