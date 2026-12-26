#!/bin/bash
# Build and run the chat autopilot in this terminal (no ShopDesk app needed). Ctrl+C stops it.
#   scripts/sapo-claude.sh            Telegram drafts only, nothing is sent to buyers
#   scripts/sapo-claude.sh --send     routine replies are sent through AutoShopee
#   scripts/sapo-claude.sh --setup    prints the address and key for the Sapo Chrome extension
#   scripts/sapo-claude.sh --key      put in AutoShopee's new key (a running runner picks it up itself)
set -e
cd "$(dirname "$0")/.."
./node_modules/.bin/vite build --config vite.standalone.config.mts --logLevel warn
exec node dist-standalone/sapo-claude.mjs "$@"
