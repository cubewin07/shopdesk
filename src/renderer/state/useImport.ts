import { useCallback, useEffect, useRef, useState } from 'react';
import type { ImportOptions, ImportPreview, ImportRecord } from '../../core/import/types';

/**
 * What importing the file would do, asked again whenever an option changes. While it is, the last answer stays;
 * `current` says whether it is about these options, so nobody imports something else than they see.
 */
export function useImportPreview(id: string, options: ImportOptions | null): { preview: ImportPreview | null; current: boolean; error: unknown } {
  const [answer, setAnswer] = useState<{ key: string; preview: ImportPreview | null; error?: unknown } | null>(null);
  const key = JSON.stringify([id, options]);
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    if (!options) return setAnswer(null);
    window.shopdesk.imports.preview(id, options).then(
      (preview) => void (n === seq.current && setAnswer({ key, preview })),
      (error: unknown) => void (n === seq.current && setAnswer({ key, preview: null, error })),
    );
    return () => void seq.current++;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is `id` and `options`
  }, [key]);
  return { preview: answer?.preview ?? null, current: answer?.key === key, error: answer?.key === key ? answer.error : undefined };
}

/** The files imported so far, newest first. Null: not read yet. */
export function useImportHistory(): { records: ImportRecord[] | null; failed: boolean } {
  const [records, setRecords] = useState<ImportRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const read = useCallback(() => {
    window.shopdesk.imports.history().then(
      (r) => {
        setRecords(r);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, []);
  useEffect(() => {
    read();
    return window.shopdesk.onEvent((e) => {
      if (e.type === 'import.done') read();
    });
  }, [read]);
  return { records, failed };
}
