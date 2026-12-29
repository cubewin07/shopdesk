import { useState } from 'react';
import { photoAddress } from '../../../shared/photo';
import { vi } from '../../i18n/vi';
import { Dialog } from '../ui/Dialog';

const MAX_W = 260;
const MAX_H = 320;

/** A photo in the chat: small, in its own shape from the start so nothing jumps, and large on a click. */
export function Photo({ messageId, size, from }: { messageId: string; size: { width: number; height: number }; from: string }) {
  const t = vi.inbox.photo;
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState<'thumb' | 'full' | null>(null);
  const scale = Math.min(MAX_W / size.width, MAX_H / size.height, 1);
  const ratio = size.width / size.height;
  const problem = (
    <span className="flex flex-col items-start gap-1 rounded-[20px] bg-paper px-4 py-3 text-sm text-muted">
      {t.failed}
      <button
        type="button"
        onClick={() => {
          setFailed(null);
          setAttempt((n) => n + 1);
        }}
        className="font-semibold text-cobalt hover:underline"
      >
        {t.retry}
      </button>
    </span>
  );
  return (
    <>
      {failed === 'thumb' ? (
        problem
      ) : (
        <button type="button" aria-label={t.enlarge(from)} title={t.enlargeHint} onClick={() => setOpen(true)} className="max-w-full cursor-zoom-in overflow-hidden rounded-[20px] bg-paper">
          <img
            src={photoAddress('thumb', messageId, attempt)}
            alt=""
            draggable={false}
            onError={() => setFailed('thumb')}
            style={{ width: Math.round(size.width * scale), aspectRatio: ratio }}
            className="block max-w-full object-cover"
          />
        </button>
      )}
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          if (failed === 'full') setFailed(null);
        }}
        title={t.title(from)}
        size="fit"
        testId="photo-large"
        footer={
          <button type="button" onClick={() => setOpen(false)} className="btn-secondary">
            {t.close}
          </button>
        }
      >
        {failed === 'full' ? (
          problem
        ) : (
          <img
            src={photoAddress('full', messageId, attempt)}
            alt={t.title(from)}
            onError={() => setFailed('full')}
            // As large as the window allows, whole.
            style={{ width: `min(80vw, 1100px, calc((100vh - 220px) * ${ratio}))`, aspectRatio: ratio }}
            className="block rounded-[12px] bg-paper object-contain"
          />
        )}
      </Dialog>
    </>
  );
}
