#!/bin/zsh
# Installs ShopDesk in Applications, or updates it, from GitHub's main branch: `pnpm app:install`.
set -eu
setopt pipefail
here="${0:A:h}"
installed="${SHOPDESK_INSTALLED:-/Applications/ShopDesk.app}"
# SHOPDESK_INSTALLED and SHOPDESK_DATA exist for the tests.
data="${SHOPDESK_DATA:-$HOME/Library/Application Support/ShopDesk}"

# Same folder and names as the button (src/main/update/backup.ts), so the newest three count together.
copy_database() {
  [[ -f "$data/shopdesk.sqlite" ]] || return 0
  local dir="$data/backups" copy
  copy="$dir/shopdesk-$(date -u '+%Y%m%dT%H%M%S')-install.sqlite"
  (umask 077; mkdir -p "$dir")
  if ! (cd "$dir" && umask 077 && /usr/bin/sqlite3 -bail "$data/shopdesk.sqlite" ".backup '${copy:t}.partial'"); then
    rm -f "$copy.partial"
    return 1
  fi
  mv "$copy.partial" "$copy" || return 1
  local copies=("$dir"/shopdesk-*.sqlite(Nn))
  (( ${#copies} <= 3 )) || rm -f "${(@)copies[1,-4]}"
}

ready="$("$here/app-build.sh" | tee /dev/stderr | sed -n 's/^READY //p')"
app="${ready#* }"

pid="$(pgrep -f "^$installed/Contents/MacOS/" | head -1 || true)"
if [[ -n "$pid" ]]; then
  print "ShopDesk is open. Quit it (Command-Q) when no reply is being sent; the new version goes in right after."
  while kill -0 "$pid" 2>/dev/null; do sleep 1; done
fi
copy_database || { print -u2 "Could not copy the database, so ShopDesk was not updated. Check for free disk space, then open ShopDesk again."; exit 6; }
"$here/swap-app.sh" "$app" "$installed"
print "Version ${ready%% *}"
