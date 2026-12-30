# Replace Sapo: stock, purchases, wholesale and cash

**Goal:** everything the owner used Sapo for that ShopDesk lacks, under Tổng quan, before 2026-12-31 ends.
**Design:** `docs/superpowers/specs/2026-12-30-stock-and-trade-design.md`. Migrations start at 027; 020 is reserved for #46.

## Task 1: Foundation
- [x] Tổng quan in parts; Thu chi moves in; ⌘0 and links into Thu chi still work
- [x] Daily backup to a chosen folder, "Sao lưu ngay" (#38, without restoring from the app)

## Task 2: Shared stock
- [x] Migration 027; `src/core/stock/`: goods, combos, links, stock lines, the opening
- [x] Orders settle against stock; held back, unknown lines, orders to check
- [x] Import of goods, stock, prices and parts from a Sapo export, with a preview
- [x] Pages: Tồn kho, Cần sửa trên sàn, Liên kết
- [x] In-store sales sell from the shared stock

## Task 3: Goods in and out
- [x] Suppliers, purchases, payments, debts; cost price as a moving average
- [x] Kiểm kho; Hàng hoàn

## Task 4: Wholesale and cash
- [x] Customers, price lists, wholesale orders with VAT and part payment, delivery slip
- [x] Sổ quỹ

## Task 5: Confirm and print
- [x] From Đơn hàng to the shop's own order page; a downloaded label PDF opens to be printed. Orders aren't marked as printed: the file doesn't say which orders are in it, and the platform shows it itself

## Task 6: Switch over
- [ ] Rehearsal on a copy with a real export; sellable, debts and open orders compared
- [ ] The final numbers, evening of 31/12, with the owner

## Later, each with its own plan
- ShopDesk reads TikTok orders itself ([plan](2026-12-30-tiktok-own-orders.md)); Lazada after that
- Official API access and stock push (#21)
- A second user (#32, #36)
