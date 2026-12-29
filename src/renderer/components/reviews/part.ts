import type { Shop } from '../../../core/domain';
import type { CarePeriod } from './period';

/** What each part of Đánh giá is given by the page. */
export interface CarePartProps {
  /** Those the page shows now. */
  shops: Shop[];
  allShops: Shop[];
  period: CarePeriod;
  onPeriod: (p: CarePeriod) => void;
  onOpenShop?: (shopId: string) => void;
  onOpenConversation?: (conversationId: string) => void;
}
