# Plan: working through orders

Design: `docs/superpowers/specs/2027-01-02-order-work-design.md`. Tests first, a commit per task.

- [ ] **1. Money beside counts.** `OrdersPage.money` and `.unpriced` by status (`orders-store.ts`); the chips show them.
- [ ] **2. Filters stay.** `OrdersView` keeps them in memory; `initialFilter`/`initialShopId` start afresh; *Bỏ lọc*.
- [ ] **3. Return figures.** `ReturnToReceive.backAt`, `Returns.figures()`; `ReturnsPage` shows them and lists what is back first.
- [ ] **4. Linked share.** `StockPage.linked` by shop; bars in `LinksPage`.
- [ ] **5. Đã soạn.** Migration 032, `PrepStore`, `OrderFilter.prepared`, `ListedOrder.preparedAt`.
- [ ] **6. Picking list.** `core/orders/pick-list.ts`, area `prep` (`list`, `mark`, `print`), `pick-html.ts`.
- [ ] **7. Ticking.** `OrdersTable` tick boxes, the bar, the dialog.
- [ ] **8. Steps.** `core/orders/order-story.ts`, `prep.story`, the order's sheet and its links.
- [ ] **9. Checks.** Lint, types, tests, e2e with the fake shop at 1040 and 1440 px.
