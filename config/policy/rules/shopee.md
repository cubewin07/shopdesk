# Shopee (Vietnam): seller chat rules

Last verified: 2026-12-12. Re-check the sources before relying on penalty details.

## Sources

- [Vi phạm Quy định Chat tại Shopee là gì?](https://banhang.shopee.vn/edu/article/11350/Vi-pham-Quy-dinh-Chat), Shopee Uni, updated 03-06-2026
- [Quy định về việc sử dụng phần mềm thứ ba đối với Người bán](https://banhang.shopee.vn/edu/article/12339/quy-dinh-ve-su-dung-phan-mem-thu-ba-doi-voi-nguoi-ban-tai-shopee), Shopee Uni, updated 21-04-2023
- Owner's rules: skill `mau-tin-nhan-nhanh-shop` (`tu-cam.md`)

## Prohibited in chat (official), with penalty

| Violation | Penalty |
|---|---|
| Steering a buyer to trade outside Shopee (contact details, other platforms, off-platform payment) | 1st: 2 Sao Quả Tạ points · 2nd: account restricted · 3rd: 3 points. Shopee may treat it as fraud, with heavier penalties |
| Asking, pushing or pressuring a buyer to cancel an order | 1st: warning + 2 points |
| Vulgar, insulting, threatening or discriminatory language | 1–2 messages/week: warning; 3+/week: warning + 2 points · 2nd: restricted |
| Advertising off-Shopee products or services, or external sites and social channels | Account locked |
| Ads for fake engagement (likes, reviews, orders) | Account locked |
| Fraud or suspected fraud | Account locked |
| Adult content | 1st: warning + 2 points · 2nd: account locked |
| Banned products | See Shopee's banned-products policy |

The policy page also says:
- don't sabotage competitors: no bad reviews of them, no badmouthing them
- don't collude to fake transactions

## Third-party software and automatic messages

Since 01/04/2022, Shopee **blocks the Chat channel** of sellers who use third-party software that logs in to Shopee on a non-Shopee domain *and* sends automatic messages to buyers. Software registered on Shopee Open Platform is not in that category.

**What this means for ShopDesk**
- Sapo is a registered integration. ShopDesk sends through Sapo's own composer and never logs in to Shopee.
- The owner approves every message (approve-first).
- Even so, keep the volume human-like: outbox pacing on, no bulk or unsolicited messages, and replies only to buyers who wrote first.
- Treat any auto-send mode for Shopee as an owner decision made knowing this rule.

## Machine rules

- Keyword guard: `config/policy/banned-words.yaml` (common list plus `byPlatform.shopee`).
- Limits: `config/policy/platforms.yaml` (`maxLength` 600, `maxConsecutiveSellerMessages` 5, `replyWindowDays` 7). These are ShopDesk's own conservative choices, **unverified** against an official limit.
- Meaning-level rules (cancellation pressure, rudeness, absolute claims) are in the handbook. The gate escalates anything touching returns, cancellations or complaints.
