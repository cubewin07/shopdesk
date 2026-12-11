import { useEffect, useState } from 'react';
import { HOLDING_DELAYS, type HoldingDelay } from '../../core/replies/holding-delay';
import { vi } from '../i18n/vi';
import { Select } from './ui/Select';
import { useToast } from './ui/Toast';

const t = vi.approvalSettings;

/** Cài đặt → Duyệt tin: how long an escalation waits for the owner before the holding message (spec §6.4). */
export function ApprovalSettings() {
  const [delay, setDelay] = useState<HoldingDelay | null>(null);
  const toast = useToast();

  useEffect(() => {
    void window.shopdesk.replies.holdingDelay().then(setDelay);
  }, []);

  const change = (value: HoldingDelay) => {
    setDelay(value);
    void window.shopdesk.replies.setHoldingDelay(value).then(() => toast.show({ tone: 'success', title: t.saved(t.options[value]) }));
  };

  return (
    <section className="card p-6">
      <h2 className="section-title mb-3">{t.title}</h2>
      <label htmlFor="holding-delay" className="mr-2 text-sm">
        {t.holdingDelay}
      </label>
      <Select id="holding-delay" data-testid="holding-delay" value={delay ?? '10'} disabled={delay === null} onChange={(e) => change(e.target.value as HoldingDelay)}>
        {HOLDING_DELAYS.map((d) => (
          <option key={d} value={d}>
            {t.options[d]}
          </option>
        ))}
      </Select>
      <p className="mt-1 text-xs text-muted">{t.help}</p>
    </section>
  );
}
