#!/bin/zsh
# Builds ShopDesk from GitHub's main branch, away from any folder a person works in.
#   app-build.sh [commit]
# The newest main, or that commit of it: the button gives the one that passed CI.
# Changes nothing that is installed. Used by `pnpm app:install` and by the button in Cài đặt.
#
# Prints "STEP fetch|install|package|check" as it goes and, at the end, "READY <commit> <app>".
# Everything else it prints is log. Exits non-zero on the first failure.
#
# SHOPDESK_HOME and SHOPDESK_SOURCE_URL exist for the tests.
set -eu
setopt pipefail

wanted="${1:-}"
[[ -z "$wanted" || "$wanted" =~ '^[0-9a-f]{40}$' ]] || { print -u2 "not a commit: $wanted"; exit 6; }
home_dir="${SHOPDESK_HOME:-$HOME/.shopdesk}"
url="${SHOPDESK_SOURCE_URL:-https://github.com/cubewin07/shopdesk.git}"
source_dir="$home_dir/source"
next_dir="$home_dir/next"
lock="$home_dir/build.lock"

# Set by whoever started us (Electron, git hooks), and wrong for the commands below.
unset ELECTRON_RUN_AS_NODE GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE NODE_OPTIONS
export GIT_TERMINAL_PROMPT=0 CI=1

# An app opened from the Dock doesn't get the PATH that Terminal has. Homebrew's is in the login
# profile; nvm and friends put theirs in .zshrc, so ask an interactive shell too.
if ! command -v pnpm >/dev/null || ! command -v node >/dev/null; then
  found="$(zsh -lic 'print -r -- "SHOPDESK_PATH=$PATH"' 2>/dev/null </dev/null | sed -n 's/^SHOPDESK_PATH=//p' | tail -1 || true)"
  [[ -n "$found" ]] && export PATH="$found"
fi
for tool in git node pnpm; do
  command -v "$tool" >/dev/null || { print -u2 "missing tool: $tool"; exit 3; }
done

mkdir -p "$home_dir"
if ! mkdir "$lock" 2>/dev/null; then
  other="$(cat "$lock/pid" 2>/dev/null || true)"
  if [[ -n "$other" ]] && kill -0 "$other" 2>/dev/null; then
    print -u2 "another update is being built (process $other)"
    exit 4
  fi
  rm -rf "$lock" && mkdir "$lock"
fi
print $$ > "$lock/pid"
trap 'rm -rf "$lock"' EXIT
trap 'exit 130' INT TERM

print "STEP fetch"
if [[ -d "$source_dir/.git" ]]; then
  git -C "$source_dir" remote set-url origin "$url"
  git -C "$source_dir" fetch --quiet origin main
  git -C "$source_dir" reset --quiet --hard FETCH_HEAD
  git -C "$source_dir" clean -fdq
else
  rm -rf "$source_dir"
  git clone --quiet --branch main --single-branch "$url" "$source_dir"
fi
cd "$source_dir"
if [[ -n "$wanted" ]]; then
  git merge-base --is-ancestor "$wanted" HEAD || { print -u2 "not in main: $wanted"; exit 6; }
  git reset --quiet --hard "$wanted"
fi
commit="$(git rev-parse HEAD)"

print "STEP install"
pnpm install --frozen-lockfile

print "STEP package"
rm -rf out
pnpm package

print "STEP check"
apps=(out/*/*.app(N))
[[ ${#apps} -eq 1 ]] || { print -u2 "expected one app in out/, found ${#apps}"; exit 5; }
# Checked where it can't borrow anything from the source folder.
rm -rf "$next_dir"
mkdir -p "$next_dir"
app="$next_dir/${apps[1]:t}"
ditto "${apps[1]}" "$app"
codesign --verify --deep --strict "$app"
ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/check-app.cjs "$app"

print "READY $commit $app"
