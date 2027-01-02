import { useEffect, useState } from 'react';
import { ALERT_KINDS, DEFAULT_SERVICE_SETTINGS, LOW_RATINGS, LOW_SHARES, RATING_DAYS, ServiceSettingsSchema, WAIT_MINUTES, type ServiceSettings as Values } from '../../core/stats/service-settings';
import { vi } from '../i18n/vi';
import { Select } from './ui/Select';
import { Switch } from './ui/Switch';
import { useToast } from './ui/Toast';

const t = vi.care.settings;
/** The settings that are one number out of a few. */
type Pick = 'waitMinutes' | 'lowRatings' | 'lowShare' | 'ratingDays';

/** Cài đặt → Thông báo & chăm sóc khách: what the owner is told and when, and what counts as waiting too long or badly rated. */
export function ServiceSettings() {
  /** What stands in the fields; also a time that is not finished yet. */
  const [values, setValues] = useState<Values | null>(null);
  const toast = useToast();

  useEffect(() => {
    void window.shopdesk.service.settings().then(setValues);
  }, []);

  const change = (part: Partial<Values>) => {
    if (!values) return;
    const next = { ...values, ...part };
    setValues(next);
    if (!ServiceSettingsSchema.safeParse(next).success) return;
    window.shopdesk.service.setSettings(next).then(
      () => toast.show({ tone: 'success', title: t.saved }),
      () => {
        toast.show({ tone: 'error', title: t.failed });
        void window.shopdesk.service.settings().then(setValues);
      },
    );
  };
  const v = values ?? DEFAULT_SERVICE_SETTINGS;
  const pick = (id: Pick, options: readonly number[], label: string, name: (n: number) => string) => (
    <Select data-testid={`service-${id}`} aria-label={label} disabled={!values} value={v[id]} onChange={(e) => change({ [id]: Number(e.target.value) })}>
      {options.map((n) => (
        <option key={n} value={n}>
          {name(n)}
        </option>
      ))}
    </Select>
  );
  const time = (end: 'from' | 'to', label: string) =>
    v.quiet && <input type="time" data-testid={`service-quiet-${end}`} aria-label={label} className="field" disabled={!values} value={v.quiet[end]} onChange={(e) => change({ quiet: { ...v.quiet!, [end]: e.target.value } })} />;
  const summary = (which: 'morning' | 'evening') => (
    <div className="flex flex-col gap-2">
      <Switch testId={`service-${which}`} checked={v[which] !== null} disabled={!values} onChange={(on) => change({ [which]: on ? DEFAULT_SERVICE_SETTINGS[which] : null })} label={t[which]} description={t[`${which}Help`]} />
      {v[which] !== null && (
        <div className={`${row} pl-14`}>
          {t.at} <input type="time" data-testid={`service-${which}-time`} aria-label={`${t[which]}, ${t.at.toLowerCase()}`} className="field" disabled={!values} value={v[which]} onChange={(e) => change({ [which]: e.target.value })} />
        </div>
      )}
    </div>
  );
  const row = 'flex flex-wrap items-center gap-2 text-sm';
  const help = 'mt-1 text-xs text-muted';

  return (
    <section className="card flex flex-col gap-5 p-6">
      <h2 className="section-title">{t.title}</h2>
      <div role="group" aria-label={t.now}>
        <p className="mb-2 text-sm">{t.now}</p>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 max-xl:grid-cols-1">
          {ALERT_KINDS.map((kind) => (
            <Switch key={kind} testId={`service-alert-${kind}`} checked={v.alerts[kind]} disabled={!values} onChange={(on) => change({ alerts: { ...v.alerts, [kind]: on } })} label={t.kinds[kind]} />
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">{t.nowHelp}</p>
      </div>
      <div>
        <div className={row}>
          {t.wait} {pick('waitMinutes', WAIT_MINUTES, t.wait, (n) => t.waits[n as keyof typeof t.waits])}
        </div>
        <p className={help}>{t.waitHelp}</p>
      </div>
      <div className="flex flex-col gap-2">
        <Switch testId="service-quiet" checked={v.quiet !== null} disabled={!values} onChange={(on) => change({ quiet: on ? DEFAULT_SERVICE_SETTINGS.quiet : null })} label={t.quiet} description={t.quietHelp} />
        {v.quiet && (
          <div className={`${row} pl-14`}>
            {t.quietFrom} {time('from', t.quietFrom)} {t.quietTo} {time('to', `${t.quiet} ${t.quietTo}`)}
          </div>
        )}
      </div>
      {summary('morning')}
      {summary('evening')}
      <div role="group" aria-label={t.bad}>
        <p className="mb-2 text-sm">{t.bad}</p>
        <div className={row}>
          {t.low} {pick('lowRatings', LOW_RATINGS, t.low, t.lows)} {t.share} {pick('lowShare', LOW_SHARES, t.share, t.shares)} {t.days} {pick('ratingDays', RATING_DAYS, t.days, t.dayCounts)}
        </div>
        <p className={help}>{t.badHelp}</p>
      </div>
    </section>
  );
}
