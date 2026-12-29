import { useEffect, useState } from 'react';
import type { OpenedFile } from '../../../../core/import/types';
import { SHEET_LIMITS } from '../../../../core/sheet/types';
import { vi } from '../../../i18n/vi';
import { Spinner } from '../../ui/Spinner';

const t = vi.money.imports;

/** Where a file comes in: dropped here, or chosen in the system's dialog. */
export function DropZone({ onOpened }: { onOpened: (file: OpenedFile & { ok: true }) => void }) {
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ title?: string; body: string } | null>(null);

  // A file dropped beside the zone must not do anything.
  useEffect(() => {
    const ignore = (e: DragEvent) => e.preventDefault();
    window.addEventListener('dragover', ignore);
    window.addEventListener('drop', ignore);
    return () => {
      window.removeEventListener('dragover', ignore);
      window.removeEventListener('drop', ignore);
    };
  }, []);

  async function take(read: () => Promise<OpenedFile | null>) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const file = await read();
      if (file?.ok) return onOpened(file);
      if (file) setProblem({ title: t.notRead(file.name), body: t.problems[file.problem] });
    } catch {
      setProblem({ body: t.failed });
    } finally {
      setBusy(false);
    }
  }

  function drop(files: File[]) {
    if (files.length === 0) return;
    if (files.length > 1) return setProblem({ body: t.oneFile });
    const [f] = files as [File];
    void take(async () => {
      if (f.size > SHEET_LIMITS.fileBytes) return { ok: false, name: f.name, problem: 'too_big' };
      return window.shopdesk.imports.open({ name: f.name, modifiedAt: f.lastModified, bytes: new Uint8Array(await f.arrayBuffer()) });
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        data-testid="import-drop"
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          drop([...e.dataTransfer.files]);
        }}
        className={`flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-[20px] border-2 border-dashed px-7 py-7 transition-colors duration-[var(--dur-fast)] ${over ? 'border-cobalt bg-cobalt-tint' : 'border-control'}`}
      >
        <div className="flex min-w-0 max-w-[620px] flex-1 basis-[360px] flex-col gap-1">
          <h2 className="section-title">{t.drop}</h2>
          <p className="text-quiet">{t.dropHint}</p>
        </div>
        <button type="button" data-testid="import-choose" disabled={busy} onClick={() => void take(() => window.shopdesk.imports.choose())} className="btn-primary">
          {busy && <Spinner />}
          {busy ? t.reading : t.choose}
        </button>
      </div>
      {problem && (
        <div role="alert" data-testid="import-problem">
          {problem.title && <p className="font-semibold break-words text-lacquer">{problem.title}</p>}
          <p className={problem.title ? 'text-quiet' : 'font-semibold text-lacquer'}>{problem.body}</p>
        </div>
      )}
    </div>
  );
}
