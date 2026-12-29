import type { Shop } from '../../core/domain';
import type { OverviewReport } from '../../core/stats/overview';
import { PRODUCT_RANKINGS } from '../../core/stats/product-ranks';
import { compareCells, compareRows, compareViews, sharedLeftOut, type Cell, type CompareView } from '../../renderer/components/overview/compare-rows';
import { axisTop, formatCount, formatPct, formatShort, formatWait, vnDate, vnMonth } from '../../renderer/components/overview/format';
import { moneyPath, type MoneyPart } from '../../renderer/components/overview/money';
import { productRows } from '../../renderer/components/overview/product-rows';
import { earlierName, readsOrders, salesOf, type Figure, type Tone } from '../../renderer/components/overview/sales';
import { vi } from '../../renderer/i18n/vi';
import { platformName } from '../../shared/labels.vi';
import { fullDays, moment, periodText, shopName, shopPlatform } from './cover';
import { FONT_FACES } from './fonts';
import { html, Html } from './html';
import { reportNotes, type ReportScope } from './report-sheets';

const t = vi.exports.printed;
const o = vi.overview;

/** The app's inks (src/renderer/index.css): cobalt on white, thinner at every cost, jade for what is kept. */
const FILL: Record<MoneyPart, string> = { goods: '#2338a0', fees: '#4159b5', returns: '#6079c9', ads: '#8098da', operating: '#a0b4e6', net: '#0d7a5a' };
const STYLE = `${FONT_FACES}
@page{size:A4;margin:15mm 15mm 17mm;@bottom-left{content:"ShopDesk";font:400 8pt "Be Vietnam Pro";color:#5d668a}@bottom-right{content:"${t.page} " counter(page) "/" counter(pages);font:400 8pt "Be Vietnam Pro";color:#5d668a}}
*{box-sizing:border-box;margin:0;padding:0}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:400 9.5pt/1.45 "Be Vietnam Pro",sans-serif;color:#1a2350;font-variant-numeric:tabular-nums}
h1,h2,h3,.big{font-family:"Baloo 2","Be Vietnam Pro",sans-serif;color:#2338a0;line-height:1.15}
h1{font-size:21pt;font-weight:700}
h2{font-size:14pt;font-weight:700;margin-bottom:5pt;break-after:avoid}
h3{font-size:11.5pt;font-weight:700;padding-bottom:3pt;border-bottom:.75pt solid #cfd8e8;break-after:avoid}
section{margin-top:17pt}
ul{list-style:none}
strong{font-weight:600}
.head{display:flex;justify-content:space-between;align-items:flex-end;gap:14pt;padding-bottom:8pt;border-bottom:2pt solid #2338a0}
.head p{text-align:right}
.quiet{color:#5d668a}.up{color:#0d7a5a;font-weight:600}.down,.bad{color:#c22f2b;font-weight:600}
.big{font-size:32pt;font-weight:700;margin-bottom:1pt}.big.words{font-size:20pt}
.figures{display:flex;justify-content:space-between;gap:12pt;margin-top:10pt}
.figures dt{font-size:8.5pt;color:#5d668a;white-space:nowrap}.figures dd{white-space:nowrap}.figures dd:nth-of-type(1){font-weight:600}.figures dd+dd{font-size:8.5pt}
.dot{display:inline-block;width:8pt;height:8pt;border-radius:2.5pt;margin-right:4pt;vertical-align:-.5pt}
.dash{display:inline-block;width:11pt;height:1.5pt;border-radius:1pt;background:#5d668a;margin-right:4pt;vertical-align:3pt}
.under{margin-top:5pt}
.keys{display:flex;gap:14pt;font-size:8.5pt;color:#5d668a;margin-top:2pt}
.bar{display:flex;gap:1.5pt;height:19pt;border-radius:10pt;overflow:hidden;margin-top:3pt}.bar span{min-width:3pt;flex-basis:0}
svg{display:block;width:100%}svg text{font:400 11px "Be Vietnam Pro";fill:#5d668a}
.whole{break-inside:avoid}
table{width:100%;border-collapse:collapse}
thead{display:table-header-group}tr{break-inside:avoid}
th{font-weight:600;text-align:left}thead th{font-size:8pt;font-weight:400;color:#5d668a;padding-bottom:3pt;vertical-align:bottom}
td,tbody th{border-top:.75pt solid #cfd8e8;padding:4pt 0;vertical-align:top}
td,thead th+th{text-align:right;padding-left:7pt}td{font-weight:600}td .quiet,td.quiet{font-weight:400}
small{display:block;font-size:8pt;font-weight:400}small.up,small.down{font-weight:600}
.two{columns:2;column-gap:20pt}.two>div{break-inside:avoid;margin-bottom:12pt}
.list li{display:flex;gap:9pt;padding:3.5pt 0;border-bottom:.75pt solid #e6ecf5}.list li>span:first-child{flex:1;min-width:0;overflow-wrap:anywhere}.list li>span+span{text-align:right;white-space:nowrap}
.stars{display:grid;grid-template-columns:repeat(5,1fr);gap:9pt;margin-top:7pt;font-size:8.5pt}.stars div{height:4pt;border-radius:2pt;background:#e6ecf5;margin-bottom:2pt;overflow:hidden}.stars i{display:block;height:100%;background:#2338a0}
.notes li{padding-left:10pt;text-indent:-10pt;margin-bottom:2.5pt}.notes li::before{content:"•";display:inline-block;width:10pt;text-indent:0;color:#2338a0}`;

/** Tổng quan as a page to read and print. Nothing in it runs or loads: see `printPdf`. */
export function reportHtml(r: OverviewReport, shops: Shop[], scope: ReportScope): string {
  const body = html`<header class="head"><h1>${t.title}</h1><p><strong>${periodText(r.period.kind, r.from, r.to)}</strong><br>${scope.name}<br><span class="quiet">${t.asOf(moment(new Date(r.generatedAt)))}</span></p></header>
${sales(r, shops)}${readsOrders(r) && chart(r)}${money(r, scope.everything)}${compareViews(r).map((v) => compare(v, r, shops))}${readsOrders(r) && products(r)}${stock(r, shops)}${service(r)}
<section><h2>${t.notes}</h2><ul class="notes">${reportNotes(r, shops, scope).map((n) => html`<li>${n}</li>`)}</ul></section>`;
  const head = html`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"><title>${t.title} ${fullDays(r.from, r.to)}</title><style>${new Html(STYLE)}</style></head><body>${body}</body></html>`;
  return head.text;
}

const TONE: Record<Tone, string> = { up: 'up', down: 'down', plain: 'quiet' };
const note = (n: Figure['note']) => n && html`<dd class="${TONE[n.tone]}">${n.text}</dd>`;

function sales(r: OverviewReport, shops: Shop[]): Html {
  const s = salesOf(r, shops);
  return html`<section class="whole"><p class="big ${s.money ? '' : 'words'}">${s.headline}</p>
${s.detail && html`<p>${s.detail}</p>`}
${s.change && html`<p><span class="${TONE[s.change.tone]}">${s.change.text}</span>${s.change.than}</p>`}
${s.figures.length > 0 && html`<dl class="figures">${s.figures.map((f) => html`<div><dt>${o.sales.figures[f.id]}</dt><dd>${f.value}</dd>${note(f.note)}</div>`)}</dl>`}</section>`;
}

const [WIDTH, HEIGHT, TOP] = [680, 132, 14];
/** Sales as columns; the short line on each is the same hour or day one period earlier. In px: 680 of them are the width of the page. */
function chart(r: OverviewReport): Html | false {
  const { points, unit } = r.series;
  const top = axisTop(Math.max(0, ...points.flatMap((p) => [p.revenue ?? 0, p.previousRevenue ?? 0])));
  if (top === 0) return false;
  const n = points.length;
  const step = WIDTH / n;
  const y = (v: number) => HEIGHT - (v / top) * (HEIGHT - TOP);
  const wide = Math.min(16, step * 0.6);
  const line = Math.min(step * 0.8, wide + 8);
  const px = (v: number) => v.toFixed(1);
  const every = Math.max(1, Math.ceil(n / 11));
  const marks =
    unit === 'hour'
      ? Array.from({ length: Math.floor(n / 3) + 1 }, (_, i) => ({ x: i * 3 * step, text: `${i * 3}h` }))
      : points.map((p, i) => ({ x: (i + 0.5) * step, text: unit === 'month' ? o.board.monthShort(vnMonth(p.at)) : vnDate(p.at) })).filter((_, i) => (n - 1 - i) % every === 0);
  // Room for half a date at either end.
  const within = (x: number) => Math.min(WIDTH - 15, Math.max(15, x));
  return html`<section class="whole"><h2>${t.sales[unit]}</h2><svg viewBox="0 0 ${WIDTH} ${HEIGHT + 20}">
<line x1="0" x2="${WIDTH}" y1="${TOP}" y2="${TOP}" stroke="#e6ecf5"/><text x="0" y="${TOP - 4}">${formatShort(top)} ₫</text>
${points.map((p, i) => {
    const mid = (i + 0.5) * step;
    const known = p.revenue !== null;
    const later = p.at > r.generatedAt;
    return html`<line x1="${px(i * step)}" x2="${px((i + 1) * step)}" y1="${HEIGHT}" y2="${HEIGHT}" stroke="${later ? '#e6ecf5' : '#aebbd6'}" ${new Html(known || later ? '' : 'stroke-dasharray="2 3"')}/>
${known && p.revenue! > 0 && html`<rect x="${px(mid - wide / 2)}" y="${px(y(p.revenue!))}" width="${px(wide)}" height="${px(HEIGHT - y(p.revenue!))}" rx="2" fill="#2338a0"/>`}
${p.previousRevenue !== null && p.previousRevenue > 0 && html`<rect x="${px(mid - line / 2)}" y="${px(y(p.previousRevenue) - 1.75)}" width="${px(line)}" height="3.5" rx="1.75" fill="#5d668a" stroke="#fff" stroke-width="1.5"/>`}`;
  })}
${marks.map((m) => html`<text x="${px(within(m.x))}" y="${HEIGHT + 15}" text-anchor="middle">${m.text}</text>`)}</svg>
<p class="keys"><span><span class="dot" style="background:#2338a0"></span>${t.now}</span>${points.some((p) => p.previousRevenue !== null) && html`<span><span class="dash"></span>${t.before}: ${earlierName(r)}</span>`}</p></section>`;
}

function money(r: OverviewReport, everything: boolean): Html {
  const p = moneyPath(r, everything);
  if (p.kind === 'unknown') return html`<section class="whole"><h2>${p.title}</h2><p>${p.text}</p>${p.received && html`<p class="quiet">${p.received}</p>`}</section>`;
  return html`<section class="whole"><h2 class="${p.loss && 'bad'}">${p.title}</h2>
<div class="bar">${p.figures.filter((f) => f.size > 0).map((f) => html`<span style="flex-grow:${f.size};background:${FILL[f.part]}"></span>`)}</div>
<dl class="figures">${p.figures.map((f) => html`<div><dt>${(f.part !== 'net' || !p.loss) && html`<span class="dot" style="background:${FILL[f.part]}"></span>`}${f.label}</dt><dd class="${f.missing ? 'quiet' : f.part === 'net' ? (p.loss ? 'bad' : 'up') : ''}">${f.value}</dd>${note(f.note)}</div>`)}</dl>
${p.received && html`<p class="quiet under">${p.received}</p>`}</section>`;
}

function compare(view: CompareView, r: OverviewReport, shops: Shop[]): Html {
  const rows = compareRows(view, r, shops);
  const c = o.compare;
  const said = (x: Cell) => html`<td class="${x.quiet ? 'quiet' : x.bad ? 'bad' : ''}">${x.text}${x.under && html`<small class="${x.bad ? '' : TONE[x.under.tone]}">${x.under.text}</small>`}</td>`;
  const keys = Object.keys(c.columns) as (keyof typeof c.columns)[];
  const shared = sharedLeftOut(view, rows);
  return html`<section><h2>${view === 'platforms' ? c.title : c.titleShops}</h2><table><thead><tr><th>${c.name[view]}</th>${keys.map((k) => html`<th>${c.columns[k]}</th>`)}</tr></thead>
<tbody>${rows.map((row) => {
    const cells = compareCells(row);
    return html`<tr><th scope="row">${row.name}${view === 'shops' && html`<small class="quiet">${platformName[row.platform]}</small>`}${row.note && html`<small class="quiet">${row.note}</small>`}</th>${keys.map((k) => said(cells[k]))}</tr>`;
  })}</tbody></table>${shared && html`<p class="quiet under">${shared}</p>`}</section>`;
}

function products(r: OverviewReport): Html {
  const lists = PRODUCT_RANKINGS.map((rank) => ({ rank, rows: productRows(rank, r.topProducts) })).filter((l) => l.rows.length > 0);
  if (lists.length === 0) return html`<section><h2>${o.products.title}</h2><p>${o.products.empty.units}</p></section>`;
  return html`<section><h2>${o.products.title}</h2><div class="two">${lists.map(
    (l) => html`<div><h3>${o.products.ranks[l.rank]}</h3><ul class="list">${l.rows.map((x) => html`<li><span>${x.name}<small class="quiet">${x.beside}</small></span><span class="${x.down ? 'bad' : ''}"><strong>${x.main}</strong></span></li>`)}</ul></div>`,
  )}</div></section>`;
}

function stock(r: OverviewReport, shops: Shop[]): Html | false {
  const { low, lowTotal, outOfStock } = r.stock;
  if (low.length === 0) return false;
  const more = [lowTotal > low.length && o.stock.more(lowTotal - low.length), outOfStock > 0 && o.stock.outTotal(formatCount(outOfStock))].filter(Boolean).join(' ');
  return html`<section class="whole"><h2>${o.stock.title}</h2><ul class="list">${low.map(
    (v) => html`<li><span>${v.product}${v.variant && `, ${v.variant}`}<small class="quiet">${shopName(shops, v.shopId)}, ${shopPlatform(shops, v.shopId)}</small></span><span class="${v.stock === 0 ? 'bad' : ''}"><strong>${v.stock === 0 ? o.stock.out : o.stock.left(v.stock)}</strong></span></li>`,
  )}</ul>${more && html`<p class="quiet under">${more}</p>`}</section>`;
}

function service(r: OverviewReport): Html | false {
  const s = o.service;
  const { replies, ratings } = r.service;
  if (!replies && !ratings) return false;
  const line = (label: string, value: string, beside: string | null) => html`<li><span>${label}</span><span><strong>${value}</strong>${beside && html` <span class="quiet">${beside}</span>`}</span></li>`;
  const by = replies ? (['claude', 'people'] as const).flatMap((who) => (replies[who].medianMs === null ? [] : s.by[who](formatWait(replies[who].medianMs)))) : [];
  const beside = replies ? [replies.averageMs !== null && s.average(formatWait(replies.averageMs)), ...by].filter(Boolean).join(', ') : '';
  const star = ratings && ratings.average !== null ? ratings : null;
  return html`<section class="whole"><h2>${s.title}</h2><ul class="list">
${replies && (replies.asked === 0 ? html`<li><span>${s.noneAsked}</span></li>` : line(s.replied, formatPct(replies.answered / replies.asked), s.asked(formatCount(replies.asked))))}
${replies && replies.medianMs !== null && line(s.wait, formatWait(replies.medianMs), beside || null)}
${ratings && (star ? line(s.rating, `${star.average!.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ★`, s.ratings(formatCount(star.count))) : html`<li><span>${s.noneRated}</span></li>`)}</ul>
${star && html`<div class="stars">${([5, 4, 3, 2, 1] as const).map((k) => html`<span><div><i style="width:${(star.stars[k - 1]! / star.count) * 100}%"></i></div>${k} ★ <strong>${formatCount(star.stars[k - 1]!)}</strong></span>`)}</div>`}</section>`;
}
