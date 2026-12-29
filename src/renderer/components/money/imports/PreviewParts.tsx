import type { ImportKind, ImportOptions, ImportPreview } from '../../../../core/import/types';
import { vi } from '../../../i18n/vi';
import { formatCount, formatVnd } from '../../overview/format';
import { formatDateTime, statusClass } from '../../orders/format';
import { List } from '../../overview/List';
import { Switch } from '../../ui/Switch';
import { fieldName, headline, noteText, rest, spanText } from './text';

const t = vi.money.imports;

/** What the file brings, in one line, with what is worth knowing first. */
export function Summary({ kind, preview: p, done }: { kind: ImportKind; preview: ImportPreview; done: boolean }) {
  const missing = p.missing[0];
  if (!done && missing)
    return (
      <div role="status" data-testid="import-missing">
        <h2 className="font-display text-[30px] leading-tight font-bold text-lacquer">{t.missing(missing.map(fieldName).join(t.or))}</h2>
        <p className="text-quiet">{t.missingHint}</p>
      </div>
    );
  if (!done && p.directionUnknown)
    return (
      <p role="status" className="max-w-[720px] text-[17px] font-semibold text-lacquer">
        {t.directionUnknown[kind === 'bank' ? 'bank' : 'payouts']}
      </p>
    );
  const detail = rest(kind, p);
  return (
    <div role="status" data-testid={done ? 'import-result' : 'import-summary'}>
      <h2 className="font-display text-[30px] leading-tight font-bold text-cobalt">{headline(kind, p, done)}</h2>
      {detail && <p className="text-quiet">{detail}</p>}
    </div>
  );
}

export function Notes({ preview }: { preview: ImportPreview }) {
  if (preview.notes.length === 0) return null;
  return (
    <ul data-testid="import-notes" className="flex max-w-[860px] flex-col gap-2">
      {preview.notes.map((n) => (
        <li key={n.code} className="border-l-[3px] border-turmeric-bright pl-3 break-words text-ink">
          {noteText(n)}
        </li>
      ))}
    </ul>
  );
}

/** Orders: which days the file is about, and whether it has every order of them. */
export function Coverage({ preview: p, options, onChange }: { preview: ImportPreview; options: ImportOptions; onChange: (o: Partial<ImportOptions>) => void }) {
  if (!p.days) return null;
  const holds = p.holds && spanText(p.holds);
  const apart = p.holds !== null && p.covers.some((c) => c.from < p.holds!.from);
  return (
    <section data-testid="import-coverage" className="flex flex-col gap-4 border-t border-line pt-4">
      <Switch testId="import-complete" checked={p.complete} onChange={(complete) => onChange({ complete })} label={t.completeSwitch} description={t.completeHint} />
      {p.complete && (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {(['from', 'to'] as const).map((end) => (
              <label key={end} className="flex items-center gap-2 text-[14px] font-semibold text-muted">
                {t[end]}
                <input type="date" value={options[end] ?? p.days![end]} onChange={(e) => onChange({ [end]: e.target.value || undefined })} className="field text-[14px] font-medium" />
              </label>
            ))}
          </div>
          <div className="text-quiet">
            {holds && <p>{t.holds(holds.from, holds.to)}</p>}
            {apart && <p>{t.apart}</p>}
            {p.covers.length !== 1 && <p>{t.daysLeftOut}</p>}
          </div>
        </>
      )}
    </section>
  );
}

export function Samples({ preview }: { preview: ImportPreview }) {
  if (preview.samples.length === 0) return null;
  return (
    <List title={t.samples} empty={null}>
      {preview.samples.map((s, i) => (
        <li key={i} className="flex min-h-12 items-center gap-4 border-b border-line py-2">
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-semibold break-words">{[s.cost && t.costKinds[s.cost], s.title].filter(Boolean).join(': ')}</span>
            <span className="truncate text-[13.5px] text-muted" title={s.detail || undefined}>
              {[s.at && (s.at.length === 10 ? s.at.split('-').toReversed().join('/') : formatDateTime(s.at)), s.detail].filter(Boolean).join(' · ')}
            </span>
          </span>
          {s.status && <span className={`pill ${statusClass(s.status)}`}>{vi.orderStatus[s.status]}</span>}
          <span className="shrink-0 font-semibold tabular-nums">{s.amount === null ? '—' : formatVnd(s.amount)}</span>
        </li>
      ))}
    </List>
  );
}

export function SkippedLines({ preview: p }: { preview: ImportPreview }) {
  if (p.skipped.length === 0) return null;
  const more = p.counts.skipped - p.skipped.length;
  return (
    <List title={t.skippedTitle} aside={<span className="text-[13.5px] text-muted">{t.skipped(formatCount(p.counts.skipped))}</span>} empty={null}>
      {p.skipped.map((s) => (
        <li key={s.line} data-testid="import-skipped" className="flex items-baseline gap-4 border-b border-line py-2">
          <span className="w-[92px] shrink-0 font-semibold tabular-nums">{t.line(formatCount(s.line))}</span>
          <span className="min-w-0 break-words">
            {t.reasons[s.reason]}
            {s.value && <span className="text-muted">: {s.value}</span>}
          </span>
        </li>
      ))}
      {more > 0 && <li className="py-2 text-muted">{t.skippedMore(formatCount(more))}</li>}
    </List>
  );
}
