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
    ...shops.map((s) => ({ scope: `shop:${s.id}` as HandbookScope, label: `${s.displayName} · ${vi.platform[s.platform]}` })),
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
      <nav className="flex w-[240px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-line py-6 pr-3 pl-5">
        <h2 className="label-sm px-3 pb-2">{t.scopes}</h2>
        {scopes.map((s) => (
          <button
            key={s.scope}
            data-testid={`handbook-scope-${s.scope}`}
            onClick={() => pick(s.scope)}
            className={`min-h-[42px] w-full truncate rounded-[9px] px-3 text-left text-[14.5px] ${s.scope === scope ? 'bg-sheet font-bold text-ink' : 'font-medium text-quiet hover:bg-sheet hover:text-ink'}`}
          >
            {s.label}
          </button>
        ))}
      </nav>
      <section className="flex min-w-0 flex-1 flex-col px-8 pt-7 pb-6">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl font-bold tracking-tight">{labelOf(scope)}</h1>
          <span data-testid="handbook-version" className="text-xs text-muted">
            {t.version(doc?.version ?? 0)}
          </span>
          {status && <span className="text-xs text-muted">{status}</span>}
          <button data-testid="handbook-save" disabled={!dirty || saving} onClick={() => void save()} className="btn-primary ml-auto">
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
          className="min-h-0 flex-1 resize-none rounded-2xl border border-line bg-white p-4 font-mono text-[13.5px] leading-relaxed"
        />
        <h3 className="label-sm mt-5 mb-2">{t.proposals}</h3>
        {proposals.length === 0 ? (
          <p className="text-sm text-muted">{t.noProposals}</p>
        ) : (
          <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto">
            {proposals.map((p) => (
              <li key={p.id} data-testid={`proposal-${p.id}`} className="rounded-xl border border-jade/30 bg-jade-tint p-4">
                <div className="mb-1.5 text-[13px] text-jade-deep">
                  {t.proposalFor(labelOf(p.scope))} · {t.because}: {p.reason}
                </div>
                <p className="mb-2 whitespace-pre-wrap">{p.text}</p>
                <div className="flex flex-wrap gap-2">
                  <button data-testid={`proposal-accept-${p.id}`} onClick={() => void decide(p, true)} className="btn-claude">
                    {t.accept}
                  </button>
                  <button data-testid={`proposal-reject-${p.id}`} onClick={() => void decide(p, false)} className="btn-secondary">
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
