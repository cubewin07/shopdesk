import { useState } from 'react';
import { isOnline, type Shop } from '../../../core/domain';
import { vi } from '../../i18n/vi';
import { PartPage } from '../overview/PartPage';
import { CashPage } from './CashPage';
import { CostPricesPage } from './CostPricesPage';
import { CostsPage } from './CostsPage';
import { ImportsPage } from './ImportsPage';
import { ReconcilePage } from './ReconcilePage';

const t = vi.money;
export const MONEY_SECTIONS = ['costs', 'costPrices', 'cash', 'reconcile', 'imports'] as const;
export type MoneySection = (typeof MONEY_SECTIONS)[number];
const OPTIONS = MONEY_SECTIONS.map((value) => ({ value, label: t.sections[value] }));

export interface MoneyPageProps {
  shops: Shop[];
  onOpenSection: (section: MoneySection) => void;
}
const PAGES = { costs: CostsPage, costPrices: CostPricesPage, cash: CashPage, reconcile: ReconcilePage, imports: ImportsPage } satisfies Record<MoneySection, (p: MoneyPageProps) => unknown>;

/** The store has no payouts to check and no files to fetch. */
const ONLINE_ONLY: ReadonlySet<MoneySection> = new Set(['reconcile', 'imports']);

/** Thu chi: what the shop spends, what its goods cost, what the platforms paid, and the files it comes from. */
export function MoneyView({ shops, startAt }: { shops: Shop[]; startAt: MoneySection }) {
  const [section, setSection] = useState(startAt);
  const Page = PAGES[section];
  return (
    <PartPage testId="money" title={vi.business.parts.money} sections={{ testId: 'money-section', label: t.sectionLabel, value: section, options: OPTIONS, onChange: setSection }}>
      <Page shops={ONLINE_ONLY.has(section) ? shops.filter(isOnline) : shops} onOpenSection={setSection} />
    </PartPage>
  );
}
