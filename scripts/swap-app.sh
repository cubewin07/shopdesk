#!/bin/zsh
# Puts a newly built ShopDesk.app in place of the installed one and opens it.
#   swap-app.sh <new app> <installed app> [pid to wait for]
# Waits until that process is gone, keeps the old app in ~/.shopdesk/previous, and puts it back if
# the new one can't be copied. Something is opened at the end either way.
#
# SHOPDESK_HOME, SHOPDESK_OPEN and SHOPDESK_WAIT exist for the tests.
set -u

new="$1"
installed="$2"
pid="${3:-}"
home_dir="${SHOPDESK_HOME:-$HOME/.shopdesk}"
previous_dir="$home_dir/previous"
previous="$previous_dir/${installed:t}"
open_cmd="${SHOPDESK_OPEN:-open}"

say() { print -r -- "$(date '+%Y-%m-%d %H:%M:%S') $1" }

[[ "$installed" == /*.app && -d "$new/Contents" ]] || { say "bad arguments"; exit 2; }

if [[ -n "$pid" ]]; then
  tries=$(( ${SHOPDESK_WAIT:-60} * 5 ))
  while kill -0 "$pid" 2>/dev/null; do
    (( tries-- > 0 )) || { say "ShopDesk is still open, nothing was changed"; exit 3; }
    sleep 0.2
  done
fi

mkdir -p "$previous_dir" "${installed:h}"
had_old=0
if [[ -e "$installed" ]]; then
  # Copy first, then remove: the old app is never in only half a place.
  rm -rf "$previous"
  if ! ditto "$installed" "$previous"; then
    say "could not keep a copy of the old app, nothing was changed"
    "$open_cmd" "$installed"
    exit 4
  fi
  had_old=1
fi

if rm -rf "$installed" && ditto "$new" "$installed"; then
  say "installed $installed"
  "$open_cmd" "$installed"
  exit 0
fi

say "could not install the new app"
if (( had_old )); then
  rm -rf "$installed"
  ditto "$previous" "$installed" && say "the old app is back"
  "$open_cmd" "$installed"
fi
exit 5
