import { useEffect, useRef, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { ImportRecord, OpenedFile } from '../../../core/import/types';
import { vi } from '../../i18n/vi';
import { useImportHistory } from '../../state/useImport';
import { formatDateTime } from '../orders/format';
import { formatCount } from '../overview/format';
import { List } from '../overview/List';
import { PlatformBadge } from '../PlatformBadge';
import { shopLabel } from '../shop-display';
import { DropZone } from './imports/DropZone';
import { ImportFile } from './imports/ImportFile';
import { spanText } from './imports/text';
import type { MoneyPageProps } from './MoneyView';

const t = vi.money.imports;

/** Nhập file: what the shops' connections can't read comes in as files. Nothing is written before the owner has seen it. */
export function ImportsPage({ shops }: MoneyPageProps) {
  const [file, setFile] = useState<(OpenedFile & { ok: true }) | null>(null);
  const { records, failed } = useImportHistory();

  // The file is held in memory until the page is done with it.
  const id = useRef<string | null>(null);
  const hold = (f: typeof file) => {
    if (id.current) void window.shopdesk.imports.close(id.current);
    id.current = f?.id ?? null;
    setFile(f);
  };
  useEffect(
    () => () => {
      if (id.current) void window.shopdesk.imports.close(id.current);
    },
    [],
  );

  return (
    <div data-testid="money-imports" className="flex flex-col gap-8">
      {file ? (
        <ImportFile key={file.id} file={file} shops={shops} onAnother={() => hold(null)} />
      ) : (
        <>
          <p className="max-w-[760px] text-[17px]">{t.intro}</p>
          <DropZone onOpened={hold} />
        </>
      )}
      {failed ? (
        <p role="alert" className="font-semibold text-lacquer">
          {t.history.failed}
        </p>
      ) : (
        records && (
          <List title={t.history.title} empty={records.length === 0 ? t.history.empty : null}>
            {records.map((r) => (
              <PastImport key={r.id} record={r} shops={shops} />
            ))}
          </List>
        )
      )}
    </div>
  );
}

function PastImport({ record: r, shops }: { record: ImportRecord; shops: Shop[] }) {
  const shop = shops.find((s) => s.id === r.shopId);
  const days = r.coversFrom && r.coversTo ? spanText({ from: r.coversFrom, to: r.coversTo }) : null;
  return (
    <li data-testid="import-record" className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-2">
      <span className="w-[150px] shrink-0 font-semibold">{t.kinds[r.kind]}</span>
      <span className="flex min-w-0 flex-1 basis-[260px] flex-col">
        <span className="truncate" title={r.fileName}>
          {r.fileName}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-[13.5px] text-muted">
          {shop && <PlatformBadge platform={shop.platform} size="xs" />}
          <span className="truncate">{[shop && shopLabel(shop, shops), days && t.history.days(days.from, days.to)].filter(Boolean).join(' · ')}</span>
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end text-right tabular-nums">
        <span>{t.history.row(formatCount(r.added), formatCount(r.known), formatCount(r.skipped))}</span>
        <span className="text-[13.5px] text-muted">{formatDateTime(r.createdAt)}</span>
      </span>
    </li>
  );
}
