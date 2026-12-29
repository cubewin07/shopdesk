import { useState } from 'react';
import type { ColumnMatch, ImportKind, ImportPreview } from '../../../../core/import/types';
import { vi } from '../../../i18n/vi';
import { formatCount } from '../../overview/format';
import { List } from '../../overview/List';
import { Select } from '../../ui/Select';
import { capital, fieldName, fieldsOf, isShared } from './text';

const t = vi.money.imports;

/** Which column is what: found by name, and corrected here. */
export function ColumnList({ kind, preview, onChange }: { kind: ImportKind; preview: ImportPreview; onChange: (columns: Record<number, string | null>) => void }) {
  const [all, setAll] = useState(false);
  const { columns, missing } = preview;
  // While something is missing, the column to choose is among the unused ones.
  const open = all || missing.length > 0;
  const used = (c: ColumnMatch) => c.field !== null || c.by === 'owner';
  const hidden = columns.filter((c) => !used(c)).length;
  const chosen = Object.fromEntries(columns.filter((c) => c.by === 'owner').map((c) => [c.index, c.field]));

  function choose(c: ColumnMatch, field: string | null) {
    const next: Record<number, string | null> = { ...chosen };
    // A field that is one column moves here from the column it was on.
    if (field && !isShared(kind, field)) for (const [i, f] of Object.entries(next)) if (f === field) delete next[Number(i)];
    onChange({ ...next, [c.index]: field });
  }

  return (
    <List
      title={t.columnsTitle}
      aside={<span className="text-[13.5px] text-muted">{t.columnsHint(formatCount(preview.headerLine))}</span>}
      empty={null}
    >
      {columns
        .filter((c) => open || used(c))
        .map((c) => (
          <li key={c.index} data-testid="import-column" className="flex min-h-14 items-center gap-4 border-b border-line py-2">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={`break-words ${c.field ? 'font-semibold' : 'text-quiet'}`}>{c.header || t.noHeader}</span>
              <span className="truncate text-[13.5px] text-muted" title={c.sample || undefined}>
                {[c.sample, c.by === 'remembered' && t.remembered, c.by === 'owner' && t.byOwner].filter(Boolean).join(' · ')}
              </span>
            </span>
            <Select
              aria-label={t.columnOf(c.header || formatCount(c.index + 1))}
              value={c.field ?? ''}
              onChange={(e) => choose(c, e.target.value || null)}
              wrapperClassName="w-[230px] shrink-0"
              className={`text-[14px] ${c.field ? 'font-semibold' : 'text-muted'}`}
            >
              <option value="">{t.unused}</option>
              {fieldsOf(kind).map((f) => (
                <option key={f} value={f}>
                  {capital(fieldName(f))}
                </option>
              ))}
            </Select>
          </li>
        ))}
      {hidden > 0 && missing.length === 0 && (
        <li className="py-3">
          <button type="button" data-testid="import-columns-more" aria-expanded={all} onClick={() => setAll(!all)} className="font-semibold text-cobalt underline underline-offset-2">
            {all ? t.hideUnused : t.showUnused(formatCount(hidden))}
          </button>
        </li>
      )}
    </List>
  );
}
