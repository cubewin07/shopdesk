import { useEffect } from 'react';
import type { BuildInfo } from '../../core/update/update-flow';
import { vi } from '../i18n/vi';
import { useUpdate } from '../state/useUpdate';
import { Spinner } from './ui/Spinner';
import { useToast } from './ui/Toast';

const t = vi.update;

const day = (iso: string): string => new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function versionText({ commit, date }: BuildInfo): string {
  if (!commit) return t.unknownVersion;
  return date ? t.version(commit.slice(0, 7), day(date)) : t.versionNoDate(commit.slice(0, 7));
}

/** Settings → Cập nhật: the running version, what is new on GitHub, and the one button that installs it (spec §6.8). */
export function UpdateSettings() {
  const state = useUpdate();
  if (!state) return null;
  const { phase, unsupported } = state;
  const offer = phase.kind === 'available' || phase.kind === 'failed' ? phase.version : null;

  return (
    <section className="card p-6">
      <h2 className="section-title mb-2">{t.title}</h2>
      <p data-testid="update-version" className="mb-3 text-sm text-muted">
        {versionText(state.current)}
      </p>
      {unsupported ? (
        <p className="text-sm text-ink">{t.unsupported[unsupported]}</p>
      ) : (
        <>
          {phase.kind === 'idle' && phase.checkedAt && <p className="mb-3 text-sm font-semibold text-jade-deep">{t.upToDate(day(phase.checkedAt))}</p>}
          {phase.kind === 'failed' && (
            <p role="alert" className="mb-3 text-sm font-semibold text-lacquer">
              {t.failed[phase.why]}
            </p>
          )}
          {offer && (
            <div className="mb-4">
              <p className="text-sm font-semibold text-ink">{t.available(offer.commit.slice(0, 7))}</p>
              {offer.changes.length > 0 && (
                <ul className="mt-1.5 list-disc pl-5 text-sm leading-relaxed text-muted">
                  {offer.changes.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {phase.kind === 'updating' ? (
            <p role="status" data-testid="update-step" className="flex items-center gap-2 text-sm font-semibold text-cobalt">
              <Spinner size="sm" />
              {t.steps[phase.step]}
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {offer && (
                <button data-testid="update-start" className="btn-primary" onClick={() => void window.shopdesk.update.start()}>
                  {t.start}
                </button>
              )}
              <button data-testid="update-check" className="btn-secondary" disabled={phase.kind === 'checking'} onClick={() => void window.shopdesk.update.check()}>
                {phase.kind === 'checking' ? t.checking : t.check}
              </button>
            </div>
          )}
          {(offer || phase.kind === 'updating') && <p className="mt-3 text-[13px] leading-relaxed text-muted">{t.restartHint}</p>}
        </>
      )}
    </section>
  );
}

/** After a restart for an update: says once whether the new version is the one running. */
export function UpdateToast() {
  const { show } = useToast();
  useEffect(() => {
    void window.shopdesk.update.takeNotice().then((n) => {
      if (n) show({ tone: n === 'updated' ? 'success' : 'error', title: n === 'updated' ? t.updated : t.incomplete, durationMs: 8000, testId: 'update-toast' });
    });
  }, [show]);
  return null;
}
