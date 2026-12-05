import { useCallback, useEffect, useState } from 'react';
import type { AnswerKind } from '../../../core/answers/answers-store';
import type { Shop } from '../../../core/domain';
import type { AnswerFilter, AnswerPeriod, AnswerView } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import { formatDateTime } from '../orders/format';

const t = vi.history;
const KINDS: AnswerKind[] = ['auto', 'approved', 'edited', 'instructed'];
const PERIODS: AnswerPeriod[] = ['today', '7d', 'all'];
const KIND_STYLE: Record<AnswerKind, string> = {
  auto: 'bg-green-50 text-green-700',
  approved: 'bg-blue-50 text-blue-700',
  edited: 'bg-orange-50 text-orange-700',
  instructed: 'bg-indigo-50 text-indigo-700',
};

function AnswerRow({ a, onOpen }: { a: AnswerView; onOpen: (conversationId: string) => void }) {
  const [correcting, setCorrecting] = useState(false);
  const [text, setText] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      await window.shopdesk.answers.correct(a.id, text.trim());
      setDone(true);
      setCorrecting(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li data-testid={`answer-${a.id}`} className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <span data-testid="answer-kind" className={`rounded px-2 py-0.5 text-xs font-medium ${KIND_STYLE[a.kind]}`}>
          {t.kinds[a.kind]}
        </span>
        <span className="font-semibold">{a.buyerName}</span>
        <span className="text-gray-500">· {a.shopName}</span>
        <span className="text-xs text-gray-400">·</span>
        <span className={`text-xs ${a.status === 'failed' ? 'font-medium text-red-700' : 'text-gray-500'}`}>{t.status[a.status]}</span>
        <span className="ml-auto text-xs text-gray-500">{formatDateTime(a.createdAt)}</span>
      </div>
      {a.question.length > 0 && (
        <div className="mb-2 rounded bg-gray-50 px-3 py-2 text-sm">
          <div className="mb-1 text-xs text-gray-500">{t.buyerAsked}</div>
          {a.question.map((q, i) => (
            <p key={i} className="whitespace-pre-wrap">
              {q}
            </p>
          ))}
        </div>
      )}
      <div className="mb-3 text-sm">
        <div className="mb-1 text-xs text-gray-500">{t.answered}</div>
        <p className="whitespace-pre-wrap">{a.text}</p>
      </div>
      {correcting ? (
        <div>
          <p className="mb-1 text-xs text-gray-500">{t.correctHelp}</p>
          <div className="flex gap-2">
            <input data-testid="answer-correct-text" value={text} onChange={(e) => setText(e.target.value)} placeholder={t.correctPlaceholder} className="flex-1 rounded border border-gray-300 px-3 py-1.5 text-sm" />
            <button data-testid="answer-correct-save" disabled={busy || !text.trim()} onClick={() => void save()} className="rounded bg-orange-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
              {t.correctSave}
            </button>
            <button onClick={() => setCorrecting(false)} className="rounded px-3 py-1.5 text-sm text-gray-600">
              {t.cancel}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button data-testid={`answer-open-${a.id}`} onClick={() => onOpen(a.conversationId)} className="rounded border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50">
            {t.open}
          </button>
          <button data-testid={`answer-wrong-${a.id}`} onClick={() => setCorrecting(true)} className="rounded px-3 py-1.5 text-sm text-red-700 hover:bg-red-50">
            {t.wrong}
          </button>
          {done && <span className="text-sm text-green-700">{t.corrected}</span>}
        </div>
      )}
    </li>
  );
}

/** Lịch sử trả lời: every answer Claude got to a buyer, newest first (spec §6.8). Nothing is sent from here. */
export function HistoryView({ shops, onOpenConversation }: { shops: Shop[]; onOpenConversation: (conversationId: string) => void }) {
  const [period, setPeriod] = useState<AnswerPeriod>('7d');
  const [shopId, setShopId] = useState('');
  const [kind, setKind] = useState<AnswerKind | ''>('');
  const [items, setItems] = useState<AnswerView[] | null>(null);

  const refresh = useCallback(async () => {
    const filter: AnswerFilter = { period, ...(shopId ? { shopId } : {}), ...(kind ? { kind } : {}) };
    setItems(await window.shopdesk.answers.list(filter));
  }, [period, shopId, kind]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(
    () =>
      window.shopdesk.onEvent((e) => {
        if (e.type === 'outbox.sent' || e.type === 'outbox.failed' || e.type === 'escalation.changed') void refresh();
      }),
    [refresh],
  );

  const select = 'rounded border border-gray-300 px-2 py-1 text-sm';
  return (
    <div className="mx-auto flex h-full min-h-0 max-w-3xl flex-col p-4">
      <div className="mb-3 flex flex-wrap gap-2">
        <select data-testid="history-shop" aria-label={t.allShops} className={select} value={shopId} onChange={(e) => setShopId(e.target.value)}>
          <option value="">{t.allShops}</option>
          {shops.map((s) => (
            <option key={s.id} value={s.id}>
              {s.displayName}
            </option>
          ))}
        </select>
        <select data-testid="history-kind" aria-label={t.allKinds} className={select} value={kind} onChange={(e) => setKind(e.target.value as AnswerKind | '')}>
          <option value="">{t.allKinds}</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t.kinds[k]}
            </option>
          ))}
        </select>
        <select data-testid="history-period" aria-label={t.periods[period]} className={select} value={period} onChange={(e) => setPeriod(e.target.value as AnswerPeriod)}>
          {PERIODS.map((p) => (
            <option key={p} value={p}>
              {t.periods[p]}
            </option>
          ))}
        </select>
      </div>
      {items !== null && items.length === 0 ? (
        <p className="p-8 text-center text-sm text-gray-500">{t.empty}</p>
      ) : (
        <ul className="flex min-h-0 flex-col gap-3 overflow-y-auto">
          {(items ?? []).map((a) => (
            <AnswerRow key={a.id} a={a} onOpen={onOpenConversation} />
          ))}
        </ul>
      )}
    </div>
  );
}
