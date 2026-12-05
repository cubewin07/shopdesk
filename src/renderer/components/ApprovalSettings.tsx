import { useEffect, useState } from 'react';
import { HOLDING_DELAYS, type HoldingDelay } from '../../core/replies/holding-delay';
import { vi } from '../i18n/vi';

const t = vi.approvalSettings;

/** Cài đặt → Duyệt tin: how long an escalation waits for the owner before the holding message (spec §6.4). */
export function ApprovalSettings() {
  const [delay, setDelay] = useState<HoldingDelay | null>(null);

  useEffect(() => {
    void window.shopdesk.replies.holdingDelay().then(setDelay);
  }, []);

  const change = (value: HoldingDelay) => {
    setDelay(value);
    void window.shopdesk.replies.setHoldingDelay(value);
  };

  return (
    <section className="mb-8 max-w-3xl">
      <h2 className="mb-3 text-base font-semibold">{t.title}</h2>
      <label htmlFor="holding-delay" className="mr-2 text-sm">
        {t.holdingDelay}
      </label>
      <select id="holding-delay" data-testid="holding-delay" className="rounded border border-gray-300 px-2 py-1 text-sm" value={delay ?? '10'} disabled={delay === null} onChange={(e) => change(e.target.value as HoldingDelay)}>
        {HOLDING_DELAYS.map((d) => (
          <option key={d} value={d}>
            {t.options[d]}
          </option>
        ))}
      </select>
      <p className="mt-1 text-xs text-gray-500">{t.help}</p>
    </section>
  );
}
