import type { Sale } from '../../core/store-sales/types';
import { goodsTotal } from '../../core/store-sales/types';
import type { Party } from '../../core/trade/types';
import { formatCount, formatVnd } from '../../renderer/components/overview/format';
import { vi } from '../../renderer/i18n/vi';
import { moment } from './cover';
import { FONT_FACES } from './fonts';
import { html, Html } from './html';

const t = vi.trade.slip;
const STYLE = `${FONT_FACES}
@page{size:A5;margin:11mm}
*{box-sizing:border-box;margin:0;padding:0}
body{font:400 9.5pt/1.45 "Be Vietnam Pro",sans-serif;color:#111;font-variant-numeric:tabular-nums}
h1{font:700 17pt/1.15 "Baloo 2","Be Vietnam Pro",sans-serif}
.head{display:flex;justify-content:space-between;align-items:flex-end;padding-bottom:6pt;border-bottom:1.5pt solid #111}.head p{text-align:right}
.to{margin:8pt 0}
table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{break-inside:avoid}
th{font-weight:600;text-align:left;font-size:8.5pt;padding-bottom:3pt}
td{border-top:.75pt solid #999;padding:4pt 0;vertical-align:top}
td+td,th+th{text-align:right;padding-left:7pt;white-space:nowrap}
small{display:block;font-size:8pt;color:#444}
.sums{margin:6pt 0 0 auto;width:62%}.sums td{border:0;padding:1.5pt 0}.sums .all td{border-top:1.5pt solid #111;font-weight:700;font-size:11pt;padding-top:3pt}
.sign{display:flex;margin-top:14pt;break-inside:avoid}.sign p{flex:1;text-align:center;font-weight:600;height:52pt}`;

/** What goes with the goods, for the customer to sign. Nothing in it runs or loads: see `printPdf`. */
export function slipHtml(sale: Sale, customer: Party): string {
  const paid = sale.paid ?? sale.total;
  const sum = (label: string, amount: string, all = false) => html`<tr class="${all && 'all'}"><td>${label}</td><td>${amount}</td></tr>`;
  const body = html`<header class="head"><h1>${t.title}</h1><p><strong>${sale.id}</strong><br>${moment(new Date(sale.soldAt))}</p></header>
<p class="to">${t.to} <strong>${customer.name}</strong>${customer.phone && html`<br>${t.phone} ${customer.phone}`}${customer.address && html`<br>${t.address} ${customer.address}`}</p>
<table><thead><tr><th>${t.goods}</th><th>${t.quantity}</th><th>${t.price}</th><th>${t.sum}</th></tr></thead><tbody>
${sale.items.map((i) => html`<tr><td>${i.name}<small>${[i.sku, i.variant].filter(Boolean).join(', ')}</small></td><td>${formatCount(i.quantity)}</td><td>${formatCount(i.price)}</td><td>${formatCount(i.quantity * i.price)}</td></tr>`)}
</tbody></table>
<table class="sums"><tbody>${(sale.discount > 0 || (sale.vat ?? 0) > 0) && sum(t.goodsTotal, formatVnd(goodsTotal(sale.items)))}${sale.discount > 0 && sum(t.discount, `−${formatVnd(sale.discount)}`)}${(sale.vat ?? 0) > 0 && sum(t.vat, formatVnd(sale.vat!))}
${sum(t.total, formatVnd(sale.total), true)}${sum(t.paid, formatVnd(paid))}${sum(t.left, formatVnd(sale.total - paid))}</tbody></table>
${sale.note && html`<p class="to">${t.note} ${sale.note}</p>`}
<div class="sign"><p>${t.giver}</p><p>${t.taker}</p></div>`;
  return html`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"><title>${t.title} ${sale.id}</title><style>${new Html(STYLE)}</style></head><body>${body}</body></html>`.text;
}
