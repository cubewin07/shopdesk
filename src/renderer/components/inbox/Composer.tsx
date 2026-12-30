import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import type { AnswerResult } from '../../../core/replies/reply-service';
import { vi } from '../../i18n/vi';
import { refusalLines } from './send-result';

const MIN_ROWS = 2;
const MAX_ROWS = 6;
const MAX_TEXTAREA_PX = 156;

export interface ComposerHandle {
  insert(line: string): void;
  focus(): void;
}

interface Props {
  /** Newest message the user can see; the reply is checked against it (freshness). */
  latestMessageId: string | null;
  send: (text: string, basedOnMessageId: string | null) => Promise<AnswerResult>;
  maxLength?: number | null;
  /** Says which shop the reply goes out from. */
  placeholder?: string;
  /** Claude has a draft for this chat too: offers to go back to it. */
  onShowDraft?: () => void;
  autoFocus?: boolean;
  /** What was typed here before the owner left this chat. */
  initialText?: string;
  onTextChange?: (text: string) => void;
  /** The person edited the text: true while there is some, false once cleared. Never for a restored text, nor on sending. */
  onTyping?: (active: boolean) => void;
  ref?: Ref<ComposerHandle>;
}

export function Composer({ latestMessageId, send, maxLength, placeholder, onShowDraft, autoFocus, initialText = '', onTextChange, onTyping, ref }: Props) {
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[] | null>(null);
  const busyRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const charCount = [...text].length;
  const limit = maxLength && maxLength > 0 ? maxLength : null;
  const showCounter = limit !== null && charCount >= Math.ceil(limit * 0.8);
  const overLimit = limit !== null && charCount > limit;
  const rows = Math.min(MAX_ROWS, Math.max(MIN_ROWS, text.split('\n').length));

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_PX)}px`;
    }
  }, [text]);

  const onTextChangeRef = useRef(onTextChange);
  onTextChangeRef.current = onTextChange;
  useEffect(() => onTextChangeRef.current?.(text), [text]);

  // The notice was about the conversation as it was; a new message (or another chat) makes it outdated.
  useEffect(() => setError(null), [latestMessageId]);

  useImperativeHandle(ref, () => ({
    focus: () => textareaRef.current?.focus(),
    insert(line: string) {
      onTyping?.(true);
      setText((prev) => {
        if (!prev) return line;
        return prev.endsWith('\n') ? `${prev}${line}` : `${prev}\n${line}`;
      });
      const el = textareaRef.current;
      if (el) {
        el.focus();
        requestAnimationFrame(() => {
          const end = el.value.length;
          el.setSelectionRange(end, end);
        });
      }
    },
  }));

  const submit = async () => {
    if (!text.trim() || busyRef.current || overLimit) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    // Forgotten while it is being sent: coming back mid-send must not offer the same reply again.
    onTextChange?.('');
    const keep = (refusal: string[]) => {
      setError(refusal);
      onTextChange?.(text);
    };
    try {
      const res = await send(text, latestMessageId);
      const refusal = refusalLines(res);
      if (refusal) keep(refusal);
      else setText('');
    } catch {
      keep([vi.inbox.failed]);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const alerts = overLimit && limit !== null ? [vi.inbox.overLimit(limit)] : error;

  return (
    <div className="flex flex-col gap-1.5 bg-sheet chat-column pt-3 pb-6">
      {onShowDraft && (
        <p className="px-4 text-sm text-muted">
          {vi.inbox.inlineDraft.waiting}{' '}
          <button type="button" data-testid="composer-show-draft" onClick={onShowDraft} className="font-semibold text-cobalt hover:underline">
            {vi.inbox.inlineDraft.show}
          </button>
        </p>
      )}
      {alerts && (
        <ul role="alert" data-testid="composer-error" className="rounded-[16px] bg-lacquer-tint px-4 py-2.5 text-sm text-lacquer-deep">
          {alerts.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {/* The only outline here: this is where the owner writes. */}
      <div className="flex items-end gap-2 rounded-[24px] border-2 border-line bg-white p-1.5 transition-colors duration-[var(--dur-fast)] hover:border-control focus-within:border-cobalt">
        <textarea
          ref={textareaRef}
          autoFocus={autoFocus}
          data-testid="composer-input"
          value={text}
          placeholder={placeholder ?? vi.inbox.placeholder}
          title={vi.inbox.composerHint}
          onChange={(e) => {
            setText(e.target.value);
            onTyping?.(e.target.value.trim() !== '');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          rows={rows}
          className="max-h-[156px] min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2 text-base leading-[26px] placeholder:text-muted focus:outline-none"
        />
        <button
          type="button"
          data-testid="composer-send"
          onClick={() => void submit()}
          disabled={busy || !text.trim() || overLimit}
          className="btn-primary text-sm"
        >
          {busy ? vi.inbox.sending : vi.inbox.send}
        </button>
      </div>
      {showCounter && (
        <span data-testid="composer-counter" className={`self-end text-note tabular-nums ${overLimit ? 'font-semibold text-lacquer' : 'text-muted'}`}>
          {charCount}/{limit}
        </span>
      )}
    </div>
  );
}
