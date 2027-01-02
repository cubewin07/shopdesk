# Tổng quan, a calmer look: design

**Status:** approved by the owner's side on 2027-01-01.
**Changes the look of:** `2026-12-29-overview-money-design.md` §2. No figure, part, order of parts or rule changes.
**Picture:** `docs/design/overview/calmer-look.png`, `calmer-look-small-window.png` at 1040 px, `calmer-look-pointing.png` and `calmer-look-further-down.png` (every figure is invented).

**Why:** the page is read every day in place of Sapo, and should be understood in one look. It looked busy: up to four solid pills, outlined chips and buttons above the sales figure, nearly everything semibold, and last period's pale blocks flickering between 30 columns.

**Then, on the same day:** the owner's side asked to go further and left the layout to Claude, "from a good one of another app". See *The second step*.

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

## The second step

Two ideas come from Shopify's analytics pages; the look stays enamelware (ruled lines, no cards).

| | Trade-off |
|---|---|
| **A band of figures that choose the chart** (chosen) | Each figure can be seen over time without another chart on the page |
| A small chart beside every figure | Six more charts, too small to read a day from |
| A floating panel per part, moved by the owner | Cards, and nothing stands where the owner knows it |

- **Band:** the whole width, sales first and largest, then orders, units, average order, cancelled and returned. The chosen one is tinted and underlined like the open tab. The chart draws it against the period before, and its title, scale and words follow. Sales are chosen at first. Without sales in the period, or with nothing to draw, sales stay words and there is no band.
- **Data:** each chart column (`OverviewPoint`) carries every figure, now (`totals`) and a period earlier (`before`). The same rules say when one isn't known. An average of no orders is none, not 0.
- **Rows:** every row stands on the same two columns: chart and Việc đang chờ, Bạn giữ lại and Chăm sóc khách, Sản phẩm and Sắp hết hàng. Chăm sóc khách moves up for this. In the smallest window the last two rows stand below each other.
- **Sản phẩm:** the first five, and all ten on request.

## The third step

Asked to polish it further. No figure, part or order of parts changes; where this differs from the above, this holds.

- **Sales chart:** the period before is a short level on each column, not a line: days are compared one by one, and a line through 30 of them only zigzags. No level where the period before had none or isn't known. The chart grows from 300 to at most 420 px, so it ends where Việc đang chờ does.
- **Band:** names, figures and changes each stand on one line across it.
- **Từng shop and So các sàn:** the same first two columns, name then sales, so both are read straight down.
- **Switches beside a title** (day/week, platform/shop, product ranking): on a pale track, so they end at the part's edge. Other pages keep theirs.
- **Lines:** every part starts under one, Bạn giữ lại too, and no list ends with one. In Việc đang chờ the counts start at the edge, under the title.

## The fourth step

About using the page, not its look at rest.

- **Pointing at a column** says its figures beside it, in the sales chart and in Từng shop, where the eye already is. Before, they stood in a line above the chart or at the far end of the title. That line now keeps the best column. The arrow keys show the same, and a screen reader hears the whole sentence as before.
- **Further down the page** a slim bar says which period and shops are being read and what they sold, with *Đổi kỳ, đổi shop* leading back to the controls. It is only there once they are out of sight. The controls themselves don't stay: two or three lines of them would take too much of a 640 px window.
