# CLAUDE.md

@AGENTS.md

## Claude Code specifics

- Execute phase plans with the `superpowers:executing-plans` or `superpowers:subagent-driven-development` skills. Write new phase plans with `superpowers:writing-plans`, after the previous phase is done.
- **Commit after each plan task** (and each distinct step within it), as described in AGENTS.md → "Commit small and often". Don't batch several tasks into one commit.
- When a phase needs a real Shopee, TikTok or Lazada login, **stop and ask the user to log in** in the app or spike window. Never handle their credentials, even if they paste them in chat. Don't write pasted credentials to files or memory.
- Shopee Seller Center for Vietnam is `https://banhang.shopee.vn/`.
- Later, ShopDesk itself exposes an MCP server (`shopdesk`) for running Claude "on duty". That's a runtime feature of the app, not a tool for developing this repo.
