import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Shop } from '../../../../core/domain';
import { needsShop, type ImportKind, type ImportOptions, type ImportPreview, type OpenedFile } from '../../../../core/import/types';
import { ALWAYS } from '../../../../core/finance/types';
import { vnDate } from '../../../../core/stats/period';
import { vi } from '../../../i18n/vi';
import { useImportPreview } from '../../../state/useImport';
import { shopLabel } from '../../shop-display';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { Select } from '../../ui/Select';
import { Spinner } from '../../ui/Spinner';
import { Switch } from '../../ui/Switch';
import { ColumnList } from './ColumnList';
import { Coverage, Notes, Samples, SkippedLines, Summary } from './PreviewParts';
import { isGone } from './text';

const t = vi.money.imports;
const KINDS: readonly ImportKind[] = ['orders', 'payouts', 'products', 'ads', 'costs', 'bank'];

/** One opened file: what it is, whose it is, what it would bring in, and the button that brings it in. */
export function ImportFile({ file, shops, onAnother }: { file: OpenedFile & { ok: true }; shops: Shop[]; onAnother: () => void }) {
  const [kind, setKind] = useState<ImportKind | null>(file.guess);
  const [shopId, setShopId] = useState(shops.length === 1 ? shops[0]!.id : '');
  // What was chosen for this kind of file; another kind, shop or sheet starts over.
  const [more, setMore] = useState<Partial<ImportOptions>>({});
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportPreview | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const change = (o: Partial<ImportOptions>) => setMore((m) => ({ ...m, ...o }));

  const shop = shops.find((s) => s.id === shopId);
  const withoutShop = kind !== null && needsShop(kind) && !shop;
  const options: ImportOptions | null = kind && !withoutShop ? { ...more, kind, ...(shop && kind !== 'bank' && { shopId: shop.id }) } : null;
  const { preview, current, error } = useImportPreview(file.id, options);
  const problem = failure ?? error;
  const shown = result ?? preview;
  const ready = preview !== null && current && preview.missing.length === 0 && !preview.directionUnknown && preview.counts.added + preview.counts.known > 0;

  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);

  async function run() {
    if (!ready || importing) return;
    setImporting(true);
    setFailure(null);
    try {
      setResult(await window.shopdesk.imports.run(file.id, options!));
    } catch (e) {
      setFailure(e);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 ref={title} tabIndex={-1} data-testid="import-file-name" className="section-title min-w-0 break-words outline-none">
          {file.name}
        </h2>
        <button type="button" data-testid="import-another" disabled={importing} onClick={onAnother} className="btn-secondary">
          {t.another}
        </button>
      </div>

      {!result && (
        <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span aria-hidden="true" className="label-sm">
              {t.kindLabel}
            </span>
            <SegmentedControl
              testId="import-kind"
              ariaLabel={t.kindLabel}
              value={kind ?? ('' as ImportKind)}
              options={KINDS.map((value) => ({ value, label: t.kinds[value] }))}
              onChange={(k) => {
                setKind(k);
                setMore({});
              }}
            />
          </div>
          {kind && kind !== 'bank' && shops.length > 0 && (
            <Labelled label={t.shop}>
              <Select
                data-testid="import-shop"
                value={shopId}
                onChange={(e) => {
                  setShopId(e.target.value);
                  setMore({});
                }}
                className="min-w-[210px]"
              >
                {needsShop(kind) ? !shop && <option value="">{t.pickShop}</option> : <option value="">{t.shared}</option>}
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {shopLabel(s, shops)}
                  </option>
                ))}
              </Select>
            </Labelled>
          )}
          {preview && preview.sheets.length > 1 && (
            <Labelled label={t.sheet}>
              <Select value={preview.sheet} onChange={(e) => setMore({ sheet: Number(e.target.value) })}>
                {preview.sheets.map((name, i) => (
                  <option key={i} value={i}>
                    {name}
                  </option>
                ))}
              </Select>
            </Labelled>
          )}
        </div>
      )}

      {!kind && <p className="text-[17px]">{t.pickKind}</p>}
      {withoutShop && <p className="text-[17px]">{shops.length > 0 ? t.needShop : t.noShop}</p>}
      {options && !shown && !problem && (
        <p className="flex items-center gap-3 text-muted">
          <Spinner /> {t.working}
        </p>
      )}
      {problem != null && (
        <p role="alert" className="font-semibold text-lacquer">
          {isGone(problem) ? t.gone : t.failed}
        </p>
      )}

      {kind && !withoutShop && shown && (
        <div aria-busy={!result && !current} className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <Summary kind={kind} preview={shown} done={result !== null} />
            {!result && (
              <button type="button" data-testid="import-run" disabled={!ready || importing} onClick={() => void run()} className="btn-primary">
                {importing && <Spinner />}
                {importing ? t.importing : t.import}
              </button>
            )}
          </div>
          {!result && <Notes preview={shown} />}
          {!result && kind === 'orders' && <Coverage preview={shown} options={more as ImportOptions} onChange={change} />}
          {!result && kind === 'payouts' && shown.columns.some((c) => c.field === 'payoutRef') && shown.columns.some((c) => c.field === 'orderId') && (
            <Switch testId="import-whole" checked={more.wholePayouts ?? false} onChange={(wholePayouts) => change({ wholePayouts })} label={t.wholePayouts} description={t.wholePayoutsHint} />
          )}
          {!result && shown.notes.some((n) => n.code === 'costs_differ') && (
            <Switch testId="import-add" checked={more.addToKnown ?? false} onChange={(addToKnown) => change({ addToKnown })} label={t.addToKnown} description={t.addToKnownHint} />
          )}
          {!result && (kind === 'ads' || kind === 'costs') && !shown.columns.some((c) => c.field === 'day') && (
            <Labelled label={t.month}>
              <input type="month" data-testid="import-month" value={more.month ?? ''} onChange={(e) => change({ month: e.target.value || undefined })} className="field self-start text-[14px] font-medium" />
            </Labelled>
          )}
          {!result && kind === 'products' && shown.columns.some((c) => c.field === 'cost') && !shown.columns.some((c) => c.field === 'appliesFrom') && (
            <AppliesFrom value={more.appliesFrom} onChange={(appliesFrom) => change({ appliesFrom })} />
          )}
          <div className="grid grid-cols-2 items-start gap-x-14 gap-y-8 max-xl:grid-cols-1">
            {!result && <ColumnList key={`${kind}-${shown.sheet}`} kind={kind} preview={shown} onChange={(columns) => change({ columns })} />}
            <div className="flex min-w-0 flex-col gap-8">
              {!result && <Samples preview={shown} />}
              <SkippedLines preview={shown} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** From when the cost prices of the file hold. The importer takes today when nothing is chosen. */
function AppliesFrom({ value, onChange }: { value: string | undefined; onChange: (day: string | undefined) => void }) {
  const always = value === ALWAYS;
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
      <div className="flex flex-col gap-1.5">
        <span aria-hidden="true" className="label-sm">
          {t.appliesLabel}
        </span>
        <SegmentedControl
          testId="import-applies"
          ariaLabel={t.appliesLabel}
          value={always ? 'always' : 'from'}
          options={[
            { value: 'from', label: t.applies.from },
            { value: 'always', label: t.applies.always },
          ]}
          onChange={(v) => onChange(v === 'always' ? ALWAYS : undefined)}
        />
      </div>
      {!always && <input type="date" aria-label={t.appliesFrom} value={value ?? vnDate(Date.now())} onChange={(e) => onChange(e.target.value || undefined)} className="field text-[14px] font-medium" />}
    </div>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="label-sm">{label}</span>
      {children}
    </label>
  );
}
