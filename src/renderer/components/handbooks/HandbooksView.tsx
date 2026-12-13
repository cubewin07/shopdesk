import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { Handbook, HandbookProposal, HandbookScope } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { SegmentedControl, type SegmentedOption } from '../ui/SegmentedControl';
import { useToast } from '../ui/Toast';
import { MarkdownPreview } from './MarkdownPreview';
import { parseShopInfo, SHOP_INFO_END, SHOP_INFO_START, upsertShopInfo, type ShopInfo } from './shop-info';
import { ShopInfoForm } from './ShopInfoForm';

const t = vi.handbooks;
type HandbookMode = 'info' | 'edit' | 'preview';

function stripShopInfoBlock(content: string): string {
  const startIdx = content.indexOf(SHOP_INFO_START);
  if (startIdx < 0) return content.trim();
  const endIdx = content.indexOf(SHOP_INFO_END, startIdx + SHOP_INFO_START.length);
  if (endIdx < 0) return content.trim();
  return `${content.slice(0, startIdx)}${content.slice(endIdx + SHOP_INFO_END.length)}`.trim();
}

/** Sổ tay: Markdown handbooks per scope, guided shop-info form, and Claude's proposals (spec §6.5). */
export function HandbooksView({ shops }: { shops: Shop[] }) {
  const toast = useToast();
  const platforms = useMemo(() => [...new Set(shops.map((s) => s.platform))], [shops]);
  const shopById = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const scopes: { scope: HandbookScope; label: string; shop?: Shop }[] = useMemo(
    () => [
      { scope: 'global', label: t.global },
      ...platforms.map((p) => ({ scope: `platform:${p}` as HandbookScope, label: t.platform(vi.platform[p]) })),
      ...shops.map((s) => ({ scope: `shop:${s.id}` as HandbookScope, label: `${s.displayName} · ${vi.platform[s.platform]}`, shop: s })),
    ],
    [platforms, shops],
  );
  const labelOf = (s: string) => scopes.find((item) => item.scope === s)?.label ?? s;

  const [scope, setScope] = useState<HandbookScope>('global');
  const [doc, setDoc] = useState<Handbook | null>(null);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<HandbookMode>('edit');
  const [formInfo, setFormInfo] = useState<ShopInfo>({});
  const [formDirty, setFormDirty] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [proposals, setProposals] = useState<HandbookProposal[]>([]);
  const savingRef = useRef(false);
  const loadedScopeRef = useRef<HandbookScope | null>(null);

  const isShopScope = scope.startsWith('shop:');
  const currentContent = isShopScope && mode === 'info' && formDirty ? upsertShopInfo(text, formInfo) : text;
  const dirty = doc !== null && currentContent !== doc.content;
  const hasExtraMarkdown = useMemo(() => stripShopInfoBlock(text).length > 0, [text]);

  const load = useCallback(async (s: HandbookScope) => {
    const d = await window.shopdesk.handbooks.get(s);
    const prevScope = loadedScopeRef.current;
    loadedScopeRef.current = s;
    setDoc(d);
    setText(d.content);
    setFormDirty(false);
    if (s.startsWith('shop:')) {
      const parsed = parseShopInfo(d.content);
      setFormInfo(parsed ?? {});
      if (parsed === null || prevScope !== s) setMode('info');
    } else {
      setFormInfo({});
      setMode('edit');
    }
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

  const switchMode = (nextMode: HandbookMode) => {
    if (nextMode === mode) return;
    if (mode === 'info' && formDirty) {
      setText(upsertShopInfo(text, formInfo));
      setFormDirty(false);
    } else if (nextMode === 'info') {
      setFormInfo(parseShopInfo(text) ?? {});
      setFormDirty(false);
    }
    setMode(nextMode);
  };

  const save = async () => {
    if (!dirty || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    const nextContent = currentContent;
    try {
      const version = await window.shopdesk.handbooks.save(scope, nextContent);
      setDoc({ scope, content: nextContent, version, updatedAt: new Date().toISOString() });
      setText(nextContent);
      if (isShopScope) {
        setFormInfo(parseShopInfo(nextContent) ?? {});
        setFormDirty(false);
      }
      setStatus(t.saved);
      toast.show({ tone: 'success', title: isShopScope && mode === 'info' ? t.toastShopInfoSaved : t.toastSaved });
    } catch {
      setStatus(t.saveFailed);
      toast.show({ tone: 'error', title: t.saveFailed });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const decide = async (p: HandbookProposal, accept: boolean) => {
    await window.shopdesk.handbooks.decide(p.id, accept);
    await loadProposals();
    if (accept && p.scope === scope && !dirty) await load(scope);
  };

  const modeOptions: SegmentedOption<HandbookMode>[] = isShopScope
    ? [
        { value: 'info', label: t.tabs.info },
        { value: 'edit', label: t.tabs.markdown },
        { value: 'preview', label: t.tabs.preview },
      ]
    : [
        { value: 'edit', label: t.tabs.markdown },
        { value: 'preview', label: t.tabs.preview },
      ];

  return (
    <div className="flex h-full min-h-0">
      <nav className="flex w-[240px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-line py-6 pr-3 pl-5">
        <h2 className="label-sm px-3 pb-2">{t.scopes}</h2>
        {scopes.map((s) => {
          const shop = s.shop ?? (s.scope.startsWith('shop:') ? shopById.get(s.scope.slice(5)) : undefined);
          return (
            <button
              key={s.scope}
              type="button"
              data-testid={`handbook-scope-${s.scope}`}
              onClick={() => pick(s.scope)}
              className={`flex min-h-[42px] w-full items-center gap-2 rounded-[9px] px-3 text-left text-[14.5px] transition-colors duration-150 motion-reduce:transition-none ${
                s.scope === scope ? 'bg-sheet font-bold text-ink shadow-raise' : 'font-medium text-quiet hover:bg-sheet hover:text-ink'
              }`}
            >
              {shop && <PlatformBadge platform={shop.platform} size="xs" />}
              <span className="min-w-0 truncate">{s.label}</span>
            </button>
          );
        })}
      </nav>
      <section className="flex min-w-0 flex-1 flex-col px-8 pt-7 pb-6">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl font-bold tracking-tight">{labelOf(scope)}</h1>
          <span data-testid="handbook-version" className="text-xs text-muted">
            {t.version(doc?.version ?? 0)}
          </span>
          {status && <span className="text-xs text-muted">{status}</span>}
          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            <SegmentedControl
              value={mode}
              options={modeOptions}
              onChange={switchMode}
              ariaLabel={t.modeLabel}
              testId="handbook-mode-tabs"
            />
            <button
              type="button"
              data-testid="handbook-save"
              disabled={!dirty || saving}
              onClick={() => void save()}
              className="btn-primary transition-all duration-150 active:scale-[0.98] motion-reduce:transition-none"
            >
              {saving ? t.saving : t.save}
            </button>
          </div>
        </div>

        {isShopScope && mode === 'info' ? (
          <ShopInfoForm
            value={formInfo}
            disabled={saving}
            hasExtraMarkdown={hasExtraMarkdown}
            onChange={(next) => {
              setFormInfo(next);
              setFormDirty(true);
              setStatus(null);
            }}
          />
        ) : mode === 'preview' ? (
          <MarkdownPreview content={currentContent} />
        ) : (
          <textarea
            data-testid="handbook-editor"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setStatus(null);
            }}
            placeholder={t.placeholder}
            className="min-h-0 flex-1 resize-none rounded-2xl border border-line bg-white p-4 font-mono text-[13.5px] leading-relaxed transition-colors duration-150 focus:border-jade focus:outline-none motion-reduce:transition-none"
          />
        )}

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
                <p className="mb-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{p.text}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" data-testid={`proposal-accept-${p.id}`} onClick={() => void decide(p, true)} className="btn-claude">
                    {t.accept}
                  </button>
                  <button type="button" data-testid={`proposal-reject-${p.id}`} onClick={() => void decide(p, false)} className="btn-secondary">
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
