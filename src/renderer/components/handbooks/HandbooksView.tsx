import { useCallback, useEffect, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { Handbook, HandbookProposal, HandbookScope } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';

const t = vi.handbooks;

/** Sổ tay: Markdown handbooks per scope, plus Claude's proposals for the operator to accept (spec §6.5). */
export function HandbooksView({ shops }: { shops: Shop[] }) {
  const platforms = [...new Set(shops.map((s) => s.platform))];
  const scopes: { scope: HandbookScope; label: string }[] = [
    { scope: 'global', label: t.global },
    ...platforms.map((p) => ({ scope: `platform:${p}` as HandbookScope, label: t.platform(vi.platform[p]) })),
    ...shops.map((s) => ({ scope: `shop:${s.id}` as HandbookScope, label: `${vi.platformBadge[s.platform]} ${s.displayName}` })),
  ];
  const labelOf = (scope: string) => scopes.find((s) => s.scope === scope)?.label ?? scope;

  const [scope, setScope] = useState<HandbookScope>('global');
  const [doc, setDoc] = useState<Handbook | null>(null);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [proposals, setProposals] = useState<HandbookProposal[]>([]);
  const dirty = doc !== null && text !== doc.content;

  const load = useCallback(async (s: HandbookScope) => {
    const d = await window.shopdesk.handbooks.get(s);
    setDoc(d);
    setText(d.content);
  }, []);
  const loadProposals = useCallback(async () => setProposals(await window.shopdesk.handbooks.proposals()), []);

  useEffect(() => {
    void load(scope);
  }, [scope, load]);
  useEffect(() => {
    void loadProposals();
  }, [loadProposals]);

  const pick = (s: HandbookScope) => {
    if (s === scope || (dirty && !window.confirm(t.unsaved))) return;
    setStatus(null);
    setScope(s);
  };

  const save = async () => {
    setSaving(true);
    try {
      const version = await window.shopdesk.handbooks.save(scope, text);
      setDoc({ scope, content: text, version, updatedAt: new Date().toISOString() });
      setStatus(t.saved);
    } catch {
      setStatus(t.saveFailed);
    } finally {
      setSaving(false);
    }
  };

  const decide = async (p: HandbookProposal, accept: boolean) => {
    await window.shopdesk.handbooks.decide(p.id, accept);
    await loadProposals();
    if (accept && p.scope === scope && !dirty) await load(scope);
  };

  return (
    <div className="flex h-full min-h-0">
      <nav className="w-56 shrink-0 overflow-y-auto border-r border-gray-200 p-2">
        <h2 className="px-2 py-1 text-xs font-semibold uppercase text-gray-500">{t.scopes}</h2>
        {scopes.map((s) => (
          <button
            key={s.scope}
            data-testid={`handbook-scope-${s.scope}`}
            onClick={() => pick(s.scope)}
            className={`block w-full truncate rounded px-2 py-1.5 text-left text-sm ${s.scope === scope ? 'bg-orange-50 font-semibold text-orange-800' : 'hover:bg-gray-100'}`}
          >
            {s.label}
          </button>
        ))}
      </nav>
      <section className="flex min-w-0 flex-1 flex-col p-4">
        <div className="mb-2 flex items-center gap-3">
          <h2 className="font-semibold">{labelOf(scope)}</h2>
          <span data-testid="handbook-version" className="text-xs text-gray-500">
            {t.version(doc?.version ?? 0)}
          </span>
          {status && <span className="text-xs text-gray-600">{status}</span>}
          <button data-testid="handbook-save" disabled={!dirty || saving} onClick={() => void save()} className="ml-auto rounded bg-orange-600 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
            {saving ? t.saving : t.save}
          </button>
        </div>
        <textarea
          data-testid="handbook-editor"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setStatus(null);
          }}
          placeholder={t.placeholder}
          className="min-h-0 flex-1 resize-none rounded border border-gray-300 p-3 font-mono text-sm"
        />
        <h3 className="mt-4 mb-2 text-sm font-semibold">{t.proposals}</h3>
        {proposals.length === 0 ? (
          <p className="text-sm text-gray-500">{t.noProposals}</p>
        ) : (
          <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto">
            {proposals.map((p) => (
              <li key={p.id} data-testid={`proposal-${p.id}`} className="rounded border border-indigo-200 bg-indigo-50 p-3 text-sm">
                <div className="mb-1 text-xs text-gray-600">
                  {t.proposalFor(labelOf(p.scope))} · {t.because}: {p.reason}
                </div>
                <p className="mb-2 whitespace-pre-wrap">{p.text}</p>
                <div className="flex gap-2">
                  <button data-testid={`proposal-accept-${p.id}`} onClick={() => void decide(p, true)} className="rounded bg-indigo-600 px-3 py-1 text-white">
                    {t.accept}
                  </button>
                  <button data-testid={`proposal-reject-${p.id}`} onClick={() => void decide(p, false)} className="rounded px-3 py-1 text-gray-600 hover:bg-white">
                    {t.reject}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
