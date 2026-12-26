#!/bin/zsh
# Installs ShopDesk in Applications, or updates it, from GitHub's main branch: `pnpm app:install`.
set -eu
setopt pipefail
here="${0:A:h}"
installed="${SHOPDESK_INSTALLED:-/Applications/ShopDesk.app}"

ready="$("$here/app-build.sh" | tee /dev/stderr | sed -n 's/^READY //p')"
app="${ready#* }"

pid="$(pgrep -f "^$installed/Contents/MacOS/" | head -1 || true)"
if [[ -n "$pid" ]]; then
  print "ShopDesk is open. Quit it (Command-Q) when no reply is being sent; the new version goes in right after."
  while kill -0 "$pid" 2>/dev/null; do sleep 1; done
fi
"$here/swap-app.sh" "$app" "$installed"
print "Version ${ready%% *}"
