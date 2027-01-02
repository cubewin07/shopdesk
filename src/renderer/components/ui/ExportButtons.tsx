import { useState } from 'react';
import type { ExportRequest } from '../../../shared/exports';
import { vi } from '../../i18n/vi';
import { formatCount } from '../overview/format';
import { useToast } from './Toast';

const t = vi.exports;

/** Asks for a file; the system's dialog says where. Null while nothing is being saved, else which request is. */
function useExport(): [ExportRequest | null, (request: ExportRequest) => void] {
  const [saving, setSaving] = useState<ExportRequest | null>(null);
  const toast = useToast();
  const save = (request: ExportRequest) => {
    setSaving(request);
    void window.shopdesk.exports
      .save(request)
      .then((r) => {
        if (r) toast.show({ tone: 'success', title: t.done(r.file), body: r.rows === null ? undefined : t.rows(formatCount(r.rows)), action: { label: t.show, onClick: () => void window.shopdesk.exports.reveal() } });
      })
      .catch(() => toast.show({ tone: 'error', title: t.failed }))
      .finally(() => setSaving(null));
  };
  return [saving, save];
}

const Icon = () => (
  <svg aria-hidden="true" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 3v9m0 0 3.5-3.5M10 12 6.5 8.5M4 13.5V16h12v-2.5" />
  </svg>
);
const look = 'btn-secondary min-h-9 gap-1.5 text-[13.5px]';

/** Saves a list as Excel, with the page's filters and every row. */
export function ExportButton({ request }: { request: ExportRequest }) {
  const [saving, save] = useExport();
  return (
    <button type="button" data-testid={`export-${request.what}`} title={t.excelHint} disabled={saving !== null} onClick={() => save(request)} className={look}>
      <Icon />
      {saving ? t.saving : t.excel}
    </button>
  );
}

/** Saves what Tổng quan shows: to read and print, or to go on working with. */
export function ExportReport({ query }: { query: Extract<ExportRequest, { what: 'report' }>['query'] }) {
  const [saving, save] = useExport();
  const button = (format: 'pdf' | 'xlsx', label: string, hint: string) => (
    <button type="button" data-testid={`export-report-${format}`} title={hint} disabled={saving !== null} onClick={() => save({ what: 'report', format, query })} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold whitespace-nowrap text-quiet transition-colors duration-[var(--dur-fast)] hover:bg-cobalt-tint hover:text-cobalt disabled:cursor-not-allowed disabled:opacity-45">
      <Icon />
      {saving?.what === 'report' && saving.format === format ? t.saving : label}
    </button>
  );
  return (
    <div role="group" aria-label={t.report} className="-mr-3 flex justify-end">
      {button('pdf', t.pdf, t.pdfHint)}
      {button('xlsx', t.excel, t.excelReportHint)}
    </div>
  );
}
