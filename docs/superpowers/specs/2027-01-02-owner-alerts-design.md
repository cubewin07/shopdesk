# What the owner is told, and when: design

- **Date:** 2027-01-02
- **Status:** Approved by the user on 2027-01-02 ("build the Mac"). This is the Mac part. The iPhone part is step C of `2026-12-29-iphone-web-app-design.md`.
- **Wins over older documents** where they differ: the 24-hour return alert is now in the summary, and a buyer waits 15 minutes instead of 30.

## 1. Why

Every buyer message raised a Mac notification, 20 to 72 a day. Drafts to approve, failed replies and connection errors went only to Telegram, whose bot was removed on 2026-12-29, so they reached nobody. Returns, stock and messages ignored the quiet hours. Clicking a notification did nothing.

## 2. One list, several outlets

`src/core/owner-alerts/` keeps one list of problems and decides what is told and when. The Mac notification is its first outlet, the iPhone will be another. Nothing there imports Electron. Patching each watcher separately was rejected: the rules would be written twice.

```
stores ─► sources (what is wrong now) ─► owner_alerts (SQLite) ─► rules: now, summary, quiet ─► outlets: Mac, later iPhone
                                             └─► Tổng quan → Việc đang chờ
```

- A **source** answers one question from the stores: what is wrong right now? Null means it can't tell, and then nothing changes. So a solved problem leaves the list by itself.
- A problem has a **key** naming the occurrence: this draft, this wait, this deadline. A key that was told is never told again, also after a restart.
- A shop, goods or Claude can break again. That is a new alert, but at most one per 15 minutes.
- An alert counts as told just before it is shown, so a crash can lose one but never repeat one.

## 3. Rules

| Kind | Right away | In a summary |
|---|---|---|
| `draft` | Claude's draft needs approval | open ones |
| `waiting` | 15 minutes without an answer, no draft, nobody typing, in any shop | open ones |
| `failed` | a reply failed, with its cause | open ones |
| `return` | 3 hours or less to answer | 24 hours or less |
| `order` | `low_price`, `large_order` | `late_to_ship`, `slow_delivery`, `repeat_buyer`, `cancel_rate`, `return_rate` |
| `stock` | sold out while still listed | running low |
| `rated` | never | badly rated products |
| `shop` | logged out, needs verification; other causes as in `../plans/2027-01-02-clear-shop-alerts.md` | open ones |
| `claude` | off duty, or the autopilot stopped | open ones |

New buyer messages, new orders and settled drafts never notify.

- **Summaries.** 08:00 *Việc hôm nay*: orders to send and every open problem. 21:30 *Hôm nay*: sales and orders, and returns whose deadline passes before the owner could act in the morning (up to 3 hours after the morning summary).
- **Quiet hours** (22:00 to 07:00) hold every kind. What came in goes into the morning summary if that follows within 3 hours. Otherwise it is told, grouped, when the quiet hours end. A summary set inside the quiet hours moves: the morning one to their end, the evening one to 5 minutes before they start.
- **A summary that was missed** because the Mac was off is still shown: the morning one within 12 hours, the evening one until quiet hours or midnight. It waits 3 minutes after a start or a wake, so the shops can be read first. One per day each.
- **Grouping.** Alerts of one kind that arrive together are one notification.
- **Not news:** what the first look at a shop's orders or at the stock finds, and what a changed limit finds. It is listed, not told.
- **Solved:** a failed reply when it is put aside, the chat is answered later, or its copy turns up; the rest when their source no longer lists them.

## 4. What a click opens

ShopDesk comes forward on the chat, the order, the return, the stock list or the shop. A group opens the list its items are in. A summary opens Tổng quan.

## 5. In the app

*Việc đang chờ* in Tổng quan gets the four things it didn't show: shops that don't work, replies that failed, Claude stopped, goods running low. They come from the same list. `nextUp()` already puts drafts and waiting buyers first and stays as it is.

Cài đặt → *Thông báo & chăm sóc khách* (the existing card): which kinds alert right away, the waiting time, quiet hours, and each summary's time or off. A kind that is off is still listed and still in the summary.

## 6. Data

Migration `032_owner_alerts.sql`: the table `owner_alerts`; `outbox.failed_at`, so an old failure isn't news after the update; `order_flags.news`, which keeps what a first look found from being told. The three tables that remembered what the old watchers told (`wait_warnings`, `product_warnings`, `return_alerts`) go.

## 7. Telegram

The duty watchdog's rule and the 15-minute throttle move into `src/core/owner-alerts/` and `TelegramNotifier` uses them from there. It behaves as before until step E removes it. The phase 7 rollout digest stays Telegram-only.

## 8. For the iPhone

An outlet gets `{ kind, title, body, open }`. Settings per phone filter on `kind` in that outlet. The buyer's name is in the text, never what they wrote.
