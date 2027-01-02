# Tổng quan, a calmer look: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Work through the tasks in order, ticking each checkbox. One commit per task.

**Goal:** Tổng quan reads calmly in one look, with every figure where it was.

**Architecture:** Renderer only. Shared components (`List`, `ShareBar`, `ColumnChart`, `SegmentedControl`) get the new look through a prop or through data that only this page passes, so other pages do not change.

**Spec:** `docs/superpowers/specs/2027-01-01-overview-look-design.md`

## Global constraints

- All `data-testid`s, strings and keyboard handling stay. No new dependency.
- Text is 13, 14, 15, 18 and 20 px (`type-scale.test.ts`); colours only from `index.css`.
- At 1040 × 640 nothing scrolls sideways.
- `pnpm lint && pnpm typecheck && pnpm test` is green at every commit.

## Review focus

- The earlier period is unknown in the middle, or for all but one column: the line breaks, or is a dot; never drawn through 0.
- Nothing urgent waits: no empty ruled list above the quiet items.
- A loss: costs only, no profit bar.
- A single shop: no chips, and the exports still have their place.
- Long product and shop names at 1040 px: cut with an ellipsis, no sideways scrolling.

## Tasks

### Task 1: The period before as a line
**Files:** `ColumnChart.tsx`, `SalesChart.tsx`, `OverviewView.test.tsx`
- [x] Failing test: `column-before` is one SVG path on the columns' scale; a null in the middle starts a new `M`; a lone value is a dot (`h0`); all null draws none.
- [x] `beforeLine(columns, y)` builds the path; drawn over the columns, `sky` on a `sheet` edge. Chart height 190. Its key is a short line.

### Task 2: What waits, in two weights
**Files:** `Todo.tsx`, `OverviewView.test.tsx`
- [x] Failing test: urgent items are in `todo-urgent`, the others in `todo-rest`; without urgent items there is no `todo-urgent`.
- [x] Title `part-title`; rest in two columns, one below `xl`.

### Task 3: Money path, amounts beside names
**Files:** `MoneyPath.tsx`, `index.css`
- [x] Columns: name, amount, share, bar. Costs `bg-cost`. Existing tests stay green.

### Task 4: One solid pill, quiet controls
**Files:** `OverviewView.tsx`, `ScopeBar.tsx`, `ExportButtons.tsx`, `SalesChart`, `Compare`, `Products`
- [x] Failing test: of the page's radio groups only `overview-period` has a solid chosen option.
- [x] Header grid: date and period, scope and exports; at 1040 px date and exports, period, scope.

### Task 5: Type, lines and spacing
**Files:** `index.css`, `List.tsx`, `ShopBoard`, `Compare`, `Products`, `Stock`, `Service`, `OverviewView`
- [x] `part-title`, `List quiet`, `ShareBar thin`; regular names and changes; `line-soft` between rows; 48 px between parts.

### Task 6: Look, document, verify
- [x] Screenshots at 1440 and 1040: month, today, loss, empty. Fix what they show.
- [x] Update overview-money design §2 and spec §6.8.
- [x] lint, typecheck, test; the tour's Tổng quan e2e.

### Task 7: The second step
- [x] `OverviewPoint.totals` and `.before`, with a store test.
- [x] `FigureBand`, `metric.ts`; `SalesChart` draws the chosen figure. Tests: choosing, readouts, an empty figure.
- [x] Rows on the same two columns; five products, and all on request.
- [x] Screenshots, full checks, and the e2e specs that open the page.

### Task 8: The third step
- [x] `beforeLevels` replaces `beforeLine`; `ColumnChart` takes `fill`, the height it may grow to. Tests: levels, nothing at 0 or unknown.
- [x] `SegmentedControl track`; `FigureBand` on a subgrid; `NAME_COLUMN` and `SALES_COLUMN` shared by both tables, with a test of the column order.
- [x] Lines: `MoneyPath`, `List quiet`, `Todo`.
- [x] Screenshots, full checks, and the e2e specs that open the page.

### Task 9: The fourth step
- [x] `ChartTip`, in `ColumnChart` (`tip`) and `ShopBoard`; the readouts stay for screen readers. Failing tests first: what the two tips say.
- [x] `WhereBar`, with `periodName` and `scopeName`. Failing test first: there once the header is passed, says the scope, leads back and focuses the period.
- [x] The tour checks both in the packaged app.
