# A tidier rail

> **For agentic workers:** work through the tasks in order, ticking each checkbox. One commit per task.

**Goal:** The owner finds a page or a shop at a glance. The rail had three row sizes, a loose Góp ý without an icon, and the same warning written under every shop.

**Spec:** §6.8 (UI, Rail) and the 2026-12-29 decision log row.

**Keep:** the enamel look, ⌘1–⌘8 and their order, every page and its name, existing `data-testid`s, the pause switch always on screen. No new dependencies, no change to what is sent to buyers.

## Approaches

| Approach | Trade-off |
|---|---|
| **Group shops by platform, one line each; group the lower pages** (picked by the owner) | Shortest and calmest. A shop's stage is no longer under its name: hover, or Cài đặt → Shop. |
| Same groups, shops keep their second line | Stage always in view, but the warnings still repeat and long names are cut. |
| Only regroup the lower pages | Smallest change; the shop list stays busy. |

## Design

```
 ShopDesk            ⌕ ⌘K
 Tổng quan · Hộp thư · Cần duyệt · Đơn hàng
 ─────────────────────────
 5 shop            + Thêm
 Shopee  ⚠ 3 cần đăng nhập
 (S) Shopbepxinh         7
 TikTok Shop    ⚠ 2 có lỗi
 (T) Fivestar Tiktok    91
 ─────────────────────────
 Claude: Lịch sử trả lời · Sổ tay · [Tạm dừng Claude]
 ─────────────────────────
 ShopDesk: Nhật ký · Cài đặt · Góp ý · (Có bản mới)
```

- Every page and shop row has one height, with an icon in one column.
- Platforms in the order of `PLATFORMS`, only those with a shop; shops keep their order inside one.
- A platform's heading counts its shops with a problem: "3 cần đăng nhập", "2 có lỗi", or "2 cần xem" when they differ. The dot on the dish shows which shop.
- Stage and status stay in the shop's tooltip and in its text for screen readers.
- In a window under 760 px high the Claude and ShopDesk headings hide and rows are a little lower, so the shop list keeps its room.

## Tasks

### Task 1: Shops by platform, one line each
- [x] Tests, then `ShopList.tsx`.

### Task 2: One row size, lower pages in two groups
- [x] Tests, then `PageNav.tsx` and `Rail.tsx`.

### Task 3: Room to breathe (after the owner saw Task 2: "still very dense and packed")
Replaces the Claude and ShopDesk groups above.
- [x] Rows 42 px with 4 px between them, wider gaps between the parts; 36 px rows in a window under 760 px high.
- [x] The bottom shows only **Mục khác**, Cài đặt and the pause switch. Mục khác holds Lịch sử trả lời, Sổ tay, Nhật ký and Góp ý, opens by itself on one of their pages and folds again after. A new version is never folded away.

### Task 4: Verify
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test`, all e2e, and the tour at 1440×900 and 1040×640.
