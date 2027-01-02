import type { Shop } from '../../core/domain';
import type { PickLine, PickList } from '../../core/orders/pick-list';
import { formatCount } from '../../renderer/components/overview/format';
import { vi } from '../../renderer/i18n/vi';
import { moment, shopName } from './cover';
import { FONT_FACES } from './fonts';
import { html, Html } from './html';

const t = vi.orders.picks;
const STYLE = `${FONT_FACES}
@page{size:A4;margin:13mm}
*{box-sizing:border-box;margin:0;padding:0}
body{font:400 10.5pt/1.4 "Be Vietnam Pro",sans-serif;color:#111;font-variant-numeric:tabular-nums}
h1{font:700 18pt/1.15 "Baloo 2","Be Vietnam Pro",sans-serif}
.head{display:flex;justify-content:space-between;align-items:flex-end;padding-bottom:6pt;border-bottom:1.5pt solid #111;margin-bottom:6pt}.head p{text-align:right}
table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{break-inside:avoid}
th{white-space:nowrap;font-weight:600;text-align:left;font-size:9pt;padding:0 8pt 3pt 0}
td{border-top:.75pt solid #999;padding:5pt 8pt 5pt 0;vertical-align:top}
.box{width:20pt}.box i{display:block;width:11pt;height:11pt;border:1pt solid #111;margin-top:2pt}
.n{width:52pt;text-align:right;font-weight:700;font-size:13pt;padding-right:14pt}th.n{font-size:9pt;font-weight:600}
.of{width:42%;font-size:8.5pt}
small{display:block;font-size:8.5pt;color:#444}.short{font-weight:600;color:#111}
.say{margin-top:8pt;font-size:9.5pt;break-inside:avoid}`;

/** To take along to the shelves. It names orders and goods, never a buyer. Nothing in it runs or loads: see `printPdf`. */
export function pickHtml(list: PickList, shops: readonly Shop[], at: Date): string {
  const of = (l: PickLine) => [...Map.groupBy(l.orders, (o) => o.shopId)].map(([shopId, orders]) => html`<div>${shopName(shops, shopId)}: ${orders.map((o) => `#${o.platformOrderId}${o.quantity > 1 ? ` (${formatCount(o.quantity)})` : ''}`).join(', ')}</div>`);
  const codes = (orders: readonly { platformOrderId: string }[]) => orders.map((o) => `#${o.platformOrderId}`).join(', ');
  const pieces = list.lines.reduce((n, l) => n + l.quantity, 0);
  const body = html`<header class="head"><div><h1>${t.title}</h1>${t.about(formatCount(pieces), formatCount(list.orders.length))}</div><p>${t.madeAt(moment(at))}</p></header>
<table><thead><tr><th></th><th>${t.goods}</th><th class="n">${t.quantity}</th><th class="of">${t.forOrders}</th></tr></thead><tbody>
${list.lines.map((l) => html`<tr><td class="box"><i></i></td><td>${l.name}<small>${[l.variant, l.sku].filter(Boolean).join(', ')}</small>${l.onHand !== null && l.onHand < l.quantity && html`<small class="short">${t.short(formatCount(Math.max(0, l.onHand)))}</small>`}</td><td class="n">${formatCount(l.quantity)}</td><td class="of">${of(l)}</td></tr>`)}
</tbody></table>
${list.unnamed.length > 0 && html`<p class="say">${t.unnamed(list.unnamed.map((u) => t.unnamedOne(`#${u.platformOrderId}`, formatCount(u.quantity))).join(', '))}</p>`}
${list.left.length > 0 && html`<p class="say">${t.left(codes(list.left))}</p>`}`;
  return html`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"><title>${t.title}</title><style>${new Html(STYLE)}</style></head><body>${body}</body></html>`.text;
}
