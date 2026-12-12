import { useEffect, useState } from 'react';
import type { SapoInfo } from '../../shared/ipc';
import { vi } from '../i18n/vi';

const t = vi.sapo;
const MASK = '••••••••';

/** Settings → Sapo: what the Chrome extension needs (address and token), and whether replies really go out. */
export function SapoSettings() {
  const [info, setInfo] = useState<SapoInfo | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void window.shopdesk.sapo.info().then(setInfo);
  }, []);
  if (!info) return null;

  const address = `http://127.0.0.1:${info.port}`;
  const copy = async () => {
    await navigator.clipboard.writeText(info.token);
    setCopied(true);
  };

  return (
    <section className="card p-6">
      <h2 className="section-title mb-2">{t.title}</h2>
      <p data-testid="sapo-status" className={`mb-2 text-sm ${info.enabled && info.dryRun ? 'text-jade-deep' : 'text-lacquer'}`}>
        {!info.enabled ? t.off : info.dryRun ? t.dryRun : t.live}
      </p>
      <p className="mb-1 text-sm text-muted">{t.help}</p>
      <pre data-testid="sapo-connection" className="mb-2 overflow-x-auto rounded bg-ink px-4 py-3 font-mono text-[13px] whitespace-pre-wrap text-paper select-all">
        {`${t.address}: ${address}\n${t.token}: ${revealed ? info.token : MASK}`}
      </pre>
      <div className="flex flex-wrap gap-2">
        <button data-testid="sapo-reveal" onClick={() => setRevealed((r) => !r)} className="btn-secondary">
          {revealed ? t.hide : t.reveal}
        </button>
        <button data-testid="sapo-copy" onClick={() => void copy()} className="btn-secondary">
          {copied ? t.copied : t.copy}
        </button>
      </div>
    </section>
  );
}
