import type { Account, CashInput, CashPage } from '../core/cash/types';
import type { StockCount } from '../core/stock/counts';
import type { ReceivedLine, ReturnFigures, ReturnReceived, ReturnToReceive } from '../core/stock/returns';
import type { TradeSale } from '../core/store-sales/types';
import type { Party, PartyEntry, PartyInput, PartyKind, Paying, Purchase, PurchaseInput } from '../core/trade/types';

/** Tổng quan → Nhập hàng and Bán sỉ, and what Kho does with people's hands: counts and returns. */
export interface TradeApi {
  parties(kind: PartyKind): Promise<Party[]>;
  entries(partyId: string): Promise<PartyEntry[]>;
  saveParty(party: PartyInput, id?: string): Promise<string>;
  pay(partyId: string, paying: Paying, note: string): Promise<void>;
  /** The debt as it was agreed: the difference is written. */
  setDebt(partyId: string, debt: number, note: string): Promise<void>;
  purchases(): Promise<Purchase[]>;
  savePurchase(purchase: PurchaseInput, id?: string): Promise<string>;
  receive(purchaseId: string, paying?: Paying): Promise<void>;
  giveBack(purchaseId: string, back: { goodsId: string; quantity: number }[]): Promise<void>;
  cancelPurchase(purchaseId: string): Promise<void>;
  sales(): Promise<TradeSale[]>;
  /** Makes the delivery slip of a sale and opens it where it can be printed. */
  slip(saleId: string): Promise<void>;
  counts(): Promise<StockCount[]>;
  startCount(): Promise<string>;
  putCount(countId: string, goodsId: string, counted: number | null): Promise<void>;
  /** Returns how many goods differed. */
  finishCount(countId: string, note: string): Promise<number>;
  dropCount(countId: string): Promise<void>;
  returns(): Promise<{ waiting: ReturnToReceive[]; received: ReturnReceived[]; figures: ReturnFigures }>;
  findReturn(orderId: string): Promise<(Omit<ReturnToReceive, 'status'> & { received: boolean }) | null>;
  receiveReturn(shopId: string, platformOrderId: string, lines: ReceivedLine[], note: string): Promise<void>;
}

/** Thu chi → Sổ quỹ. */
export interface CashApi {
  page(from: string, to: string): Promise<CashPage>;
  add(entry: CashInput): Promise<void>;
  move(from: Account, amount: number, note: string): Promise<void>;
  /** What the owner counted in an account. Returns the difference written. */
  count(account: Account, amount: number, note: string): Promise<number>;
  undo(id: number): Promise<void>;
}
