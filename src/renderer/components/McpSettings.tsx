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
    <section className="mt-8 max-w-3xl">
      <h2 className="mb-2 text-base font-semibold">{t.title}</h2>
      <p data-testid="mcp-status" className={`mb-2 text-sm ${info.running ? 'text-green-700' : 'text-red-700'}`}>
        {statusText(info)} · {info.url}
      </p>
      <p className="mb-1 text-sm text-gray-600">{t.commandHelp}</p>
      <pre data-testid="mcp-command" className="mb-2 overflow-x-auto rounded bg-gray-900 px-3 py-2 text-xs whitespace-pre-wrap text-gray-100 select-all">
        {mcpCommand(info.url, revealed ? token : MASK)}
      </pre>
      <div className="mb-2 flex gap-2 text-sm">
        <button data-testid="mcp-reveal" onClick={() => setRevealed((r) => !r)} className="rounded border border-gray-300 px-3 py-1 hover:bg-gray-50">
          {revealed ? t.hide : t.reveal}
        </button>
        <button data-testid="mcp-copy" onClick={() => void copy()} className="rounded border border-gray-300 px-3 py-1 hover:bg-gray-50">
          {copied ? t.copied : t.copy}
        </button>
        <button data-testid="mcp-rotate" onClick={() => void rotate()} className="rounded border border-red-300 px-3 py-1 text-red-700 hover:bg-red-50">
          {t.rotate}
        </button>
      </div>
      <p className="text-sm text-gray-600">{t.dutyHelp}</p>
    </section>
  );
}
