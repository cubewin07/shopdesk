import { z } from 'zod';
import type { SettlementRead } from '../../core/finance/settlement-reads';
import { IncomeFormatError, orderIncomeRequest, toSettlements } from './order-income';
import type { PageRequest, PageResponse } from './page-api';

/** As between order details. */
const GAP_MS = 400;
/** One order can fail on its own. This many in a row means that Shopee isn't answering. */
const FAILS_IN_A_ROW = 3;
/** A 403 can be about this page alone, as for a sub-account that may not see money. */
const TOO_MUCH: ReadonlySet<number> = new Set([418, 429]);
/** Shopee's "need captcha" (docs/platforms/shopee.md → Phase 10 findings). */
const VERIFY = 90309999;

const Coded = z.object({ code: z.number() });

export interface IncomeReaderDeps {
  fetch: (req: PageRequest) => Promise<PageResponse>;
  sleep: (ms: number) => Promise<void>;
  log: (msg: string, details: Record<string, unknown>) => void;
}

/** What each order brought in, one after the other. `refused`: Shopee doesn't want to be asked any more; `everywhere`: nor about anything else. */
export async function readIncomes(orderCodes: readonly string[], d: IncomeReaderDeps): Promise<{ reads: SettlementRead[]; refused: boolean; everywhere: boolean }> {
  const reads: SettlementRead[] = [];
  const unnamed = new Set<string>();
  let refused = false;
  let everywhere = false;
  let inARow = 0;
  for (const [i, code] of orderCodes.entries()) {
    if (i > 0) await d.sleep(GAP_MS);
    const r = await d.fetch(orderIncomeRequest(code));
    if (r.redirect || r.status === 401) break; // signed out: the session check says so
    const said = Coded.safeParse(r.json).data?.code;
    everywhere = TOO_MUCH.has(r.status) || said === VERIFY;
    refused = everywhere || r.status === 403;
    if (refused || r.status !== 200 || said !== 0) d.log('shopee order income not read', { status: r.status, code: said ?? null });
    if (refused) break;
    let read: SettlementRead = { platformOrderId: code, lines: null };
    if (r.status === 200 && said === 0) {
      try {
        const income = toSettlements(r.json);
        if (income.orderCode === code) read = { platformOrderId: code, sourceId: income.sourceId, lines: income.lines };
        else d.log('shopee order income not readable', { fields: ['data.order_info.order_sn'] });
        for (const n of income.unnamed) unnamed.add(n);
      } catch (e) {
        if (!(e instanceof IncomeFormatError)) throw e;
        d.log('shopee order income not readable', { fields: e.fields }); // names only, never values
      }
    }
    // An outage says nothing about the order.
    if (r.status === 200) reads.push(read);
    inARow = read.lines ? 0 : inARow + 1;
    if (inARow >= FAILS_IN_A_ROW) break;
  }
  if (unnamed.size > 0) d.log('shopee order income has unknown lines', { names: [...unnamed].toSorted() });
  return { reads, refused, everywhere };
}
