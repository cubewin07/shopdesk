import { useEffect, useState } from 'react';
import type { McpInfo } from '../../shared/ipc';
import { vi } from '../i18n/vi';

const t = vi.mcp;
const MASK = '••••••••';

export const mcpCommand = (url: string, token: string) => `claude mcp add --transport http shopdesk ${url} --header "Authorization: Bearer ${token}"`;

function statusText(info: McpInfo): string {
  if (info.running) return t.running;
  if (info.error === 'EADDRINUSE') return t.portBusy(info.port);
  return info.error ? t.failed(info.error) : t.stopped;
}

/** Settings → MCP connection info: status, the `claude mcp add` command (token hidden until asked), copy and rotate. */
export function McpSettings() {
  const [info, setInfo] = useState<McpInfo | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void window.shopdesk.mcp.info().then(setInfo);
  }, []);
  if (!info) return null;

  const token = info.token ?? '';
  const copy = async () => {
    await navigator.clipboard.writeText(mcpCommand(info.url, token));
    setCopied(true);
  };
  const rotate = async () => {
    if (!window.confirm(t.rotateConfirm)) return;
    setInfo(await window.shopdesk.mcp.rotateToken());
    setCopied(false);
  };

  return (
    <section className="card p-6">
      <h2 className="section-title mb-2">{t.title}</h2>
      <p data-testid="mcp-status" className={`mb-2 text-sm ${info.running ? 'text-jade-deep' : 'text-lacquer'}`}>
        {statusText(info)} · {info.url}
      </p>
      <p className="mb-1 text-sm text-muted">{t.commandHelp}</p>
      <pre data-testid="mcp-command" className="mb-2 overflow-x-auto rounded bg-ink px-4 py-3 font-mono text-[13px] whitespace-pre-wrap text-paper select-all">
        {mcpCommand(info.url, revealed ? token : MASK)}
      </pre>
      <div className="mb-2 flex flex-wrap gap-2">
        <button data-testid="mcp-reveal" onClick={() => setRevealed((r) => !r)} className="btn-secondary">
          {revealed ? t.hide : t.reveal}
        </button>
        <button data-testid="mcp-copy" onClick={() => void copy()} className="btn-secondary">
          {copied ? t.copied : t.copy}
        </button>
        <button data-testid="mcp-rotate" onClick={() => void rotate()} className="btn-secondary text-lacquer">
          {t.rotate}
        </button>
      </div>
      <p className="text-sm text-muted">{t.dutyHelp}</p>
    </section>
  );
}
