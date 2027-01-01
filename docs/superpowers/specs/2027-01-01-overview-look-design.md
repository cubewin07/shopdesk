# Tổng quan, a calmer look: design

**Status:** approved by the owner's side on 2027-01-01.
**Changes the look of:** `2026-12-29-overview-money-design.md` §2. No figure, part, order of parts or rule changes.
**Picture:** `docs/design/overview/calmer-look.png`, and `calmer-look-small-window.png` at 1040 px (every figure is invented).

**Why:** the page is read every day in place of Sapo, and should be understood in one look. It looked busy: up to four solid pills, outlined chips and buttons above the sales figure, nearly everything semibold, and last period's pale blocks flickering between 30 columns.

**Not:** a new look (the white tray and cobalt ink stay), Sapo's cards, or changes to the other pages. Their section titles differ slightly from this page's until the owner wants them changed too.

## Approaches

| | Trade-off |
|---|---|
| **Restyle, keep every part** (chosen) | All figures stay where the owner knows them |
| Merge *Từng shop* into *So các sàn → Theo shop* | Shorter page, but the table is too wide at 1040 px |

## What changes

- **Top:** one solid pill, for the period. Other switches (day/week, platform/shop, product ranking) and the chosen platform have a pale tint. Chips and the shop picker have no outline; the exports are text buttons. At 1040 px three lines of controls, not four.
- **Type:** the rounded font only for the sales figure and the tabs. Section titles on this page are 18 px semibold in ink (`part-title`). In a row only its main figure is semibold; names, changes and warnings are regular.
- **Sales chart:** taller. This period is solid columns; the period before is one thin line with a pale edge, so it can be read across the columns. It breaks where the earlier period isn't known.
- **Bạn giữ lại:** name, amount and share stand together, then the bar. Costs are pale blue, profit jade.
- **Việc đang chờ:** has its title. What is urgent is a row each; the rest is a compact list of two columns below. Nothing is hidden, and each item still opens its page.
- **Tables and lists:** softer lines between rows, even row heights, thinner bars, 48 px between all parts.
