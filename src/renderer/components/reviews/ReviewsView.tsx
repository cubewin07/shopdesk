import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import { vi } from '../../i18n/vi';
import { ScopeSelect } from '../ScopeSelect';
import { inScope, type ShopScope } from '../shop-scope';
import { SegmentedControl } from '../ui/SegmentedControl';
import type { CarePartProps } from './part';
import type { CarePeriod } from './period';
import { PeriodSelect } from './PeriodSelect';
import { RatingsPart } from './RatingsPart';
import { RepliesPart } from './RepliesPart';

const t = vi.care;
export const CARE_SECTIONS = ['ratings', 'replies'] as const;
export type CareSection = (typeof CARE_SECTIONS)[number];
const OPTIONS = CARE_SECTIONS.map((value) => ({ value, label: t.sections[value] }));

const PARTS = { ratings: RatingsPart, replies: RepliesPart } satisfies Record<CareSection, (p: CarePartProps) => unknown>;

/** Đánh giá: what buyers think and how fast they are answered, over every shop. Read-only. */
export function ReviewsView({ shops, startAt = 'ratings', onOpenShop, onOpenConversation }: { shops: Shop[]; startAt?: CareSection; onOpenShop?: (shopId: string) => void; onOpenConversation?: (conversationId: string) => void }) {
  const [section, setSection] = useState(startAt);
  const [scope, setScope] = useState<ShopScope>('all');
  // Ratings come slowly and chats fast, so each part keeps its own period.
  const [periods, setPeriods] = useState<Record<CareSection, CarePeriod>>({ ratings: { kind: '90d' }, replies: { kind: '30d' } });
  const Part = PARTS[section];
  return (
    <div data-testid="reviews" className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 px-10 pt-7 pb-12 max-xl:px-7">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <h1 className="page-title">{section === 'ratings' ? vi.tabs.reviews : t.repliesTitle}</h1>
          <SegmentedControl testId="care-section" ariaLabel={t.sectionLabel} value={section} options={OPTIONS} onChange={setSection} />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <PeriodSelect key={section} value={periods[section]} onChange={(p) => setPeriods((cur) => ({ ...cur, [section]: p }))} />
          {shops.length > 1 && <ScopeSelect testId="reviews-scope" shops={shops} scope={scope} onScope={setScope} />}
        </div>
      </header>
      <Part
        shops={shops.filter((s) => inScope(s, scope))}
        allShops={shops}
        period={periods[section]}
        onPeriod={(p) => setPeriods((cur) => ({ ...cur, [section]: p }))}
        onOpenShop={onOpenShop}
        onOpenConversation={onOpenConversation}
      />
    </div>
  );
}
