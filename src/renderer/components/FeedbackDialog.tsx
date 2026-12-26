import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { contextLine, DESCRIPTION_MAX, FEEDBACK_KINDS, TITLE_MAX, type FeedbackContext, type FeedbackKind, type FeedbackPage, type FeedbackResult } from '../../core/feedback/feedback';
import { vi } from '../i18n/vi';
import { Dialog } from './ui/Dialog';
import { RadioCard } from './ui/RadioCard';
import { Spinner } from './ui/Spinner';
import { useToast } from './ui/Toast';

interface Props {
  open: boolean;
  /** The page behind the dialog; a shop's own page is its platform. */
  page: FeedbackPage | null;
  onClose: () => void;
}

const t = vi.feedback;
const label = 'block text-[13.5px] font-bold text-quiet';

/** Góp ý: posts a public GitHub issue (spec §6.8). Stays mounted, so closing it keeps what was typed. */
export function FeedbackDialog({ open, page, onClose }: Props) {
  const toast = useToast();
  const formId = useId();
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [includeContext, setIncludeContext] = useState(true);
  const [context, setContext] = useState<FeedbackContext | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    void window.shopdesk.feedback.context().then(setContext);
  }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending.current) return;
    if (!title.trim() || !description.trim()) return setError(t.required);
    sending.current = true;
    setBusy(true);
    setError(null);
    let result: FeedbackResult;
    try {
      result = await window.shopdesk.feedback.send({ kind, title: title.trim(), description: description.trim(), includeContext, page });
    } catch {
      result = { ok: false, why: 'unclear' };
    }
    sending.current = false;
    setBusy(false);
    if (!result.ok) return setError(result.why === 'contact' ? t.contact(result.match) : t.failed[result.why]);
    const { number, labelled } = result;
    setTitle('');
    setDescription('');
    toast.show({
      tone: 'success',
      title: t.sent(number),
      ...(labelled ? {} : { body: t.unlabelled }),
      action: { label: t.view, onClick: () => void window.shopdesk.feedback.open(number) },
      durationMs: 8000,
      testId: 'feedback-toast',
    });
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t.title}
      size="lg"
      dismissible={!busy}
      testId="feedback-dialog"
      footer={
        <>
          <button type="button" disabled={busy} className="btn-secondary min-h-11" onClick={onClose}>
            {t.cancel}
          </button>
          <button type="submit" form={formId} disabled={busy} aria-busy={busy || undefined} className="btn-primary min-h-11 px-5">
            {busy && <Spinner size="sm" />}
            {busy ? t.sending : t.submit}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={(e) => void submit(e)} className="flex flex-col gap-[18px]">
        <fieldset>
          <legend className={`${label} mb-2`}>{t.kind}</legend>
          <div className="grid grid-cols-3 gap-2.5">
            {FEEDBACK_KINDS.map((k) => (
              <RadioCard key={k} name="feedback-kind" value={k} title={t.kinds[k]} hint={t.kindHints[k]} hintId={`feedback-hint-${k}`} selected={kind === k} onSelect={() => setKind(k)} />
            ))}
          </div>
        </fieldset>

        <label className={label}>
          {t.subject}
          <input className="field mt-1.5 min-h-[46px] w-full font-normal" value={title} maxLength={TITLE_MAX} placeholder={t.subjectPlaceholder} onChange={(e) => setTitle(e.target.value)} data-autofocus="" />
        </label>

        <label className={label}>
          {t.description}
          <textarea className="field mt-1.5 w-full resize-y py-3 font-normal" rows={5} value={description} maxLength={DESCRIPTION_MAX} placeholder={t.descriptionPlaceholders[kind]} onChange={(e) => setDescription(e.target.value)} />
        </label>

        <div>
          <label className="flex cursor-pointer items-center gap-2.5 text-[14px] font-semibold text-ink">
            <input type="checkbox" className="h-4 w-4 accent-cobalt" checked={includeContext} onChange={(e) => setIncludeContext(e.target.checked)} />
            {t.includeContext}
          </label>
          {includeContext && context && <p className="mt-1 pl-[26px] text-[13px] text-muted">{contextLine(context, page)}</p>}
        </div>

        {error && (
          <p role="alert" className="text-[13.5px] font-semibold text-lacquer">
            {error}
          </p>
        )}

        <p className="text-[13.5px] leading-relaxed text-muted">{t.publicNote}</p>
      </form>
    </Dialog>
  );
}
