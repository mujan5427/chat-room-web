#!/bin/sh
set -eu

root=$(git rev-parse --show-toplevel)
cd "$root"

# Use the staged rules, so unstaged edits cannot affect this commit's check.
if ! rules=$(git show :.protected-paths); then
  printf '%s\n' 'Protected-path check failed: .protected-paths must be staged or tracked.' >&2
  exit 1
fi

blocked=0
while IFS='|' read -r path reason; do
  case "$path" in
    ''|'#'*) continue ;;
  esac
  case "$path" in
    /*) ;;
    *) printf 'Invalid protected path: %s (must start with /)\n' "$path" >&2; exit 1 ;;
  esac
  if [ -z "$reason" ]; then
    printf 'Missing protection reason for %s\n' "$path" >&2
    exit 1
  fi

  # Disabling rename detection exposes both the deleted source and added target.
  # A literal, root-anchored pathspec also handles spaces and Git glob characters.
  if git diff --cached --quiet --no-ext-diff --no-textconv --no-renames \
    --ignore-submodules=none -- ":(top,literal)${path#/}"; then
    continue
  else
    status=$?
    if [ "$status" -ne 1 ]; then
      printf 'Protected-path check failed while inspecting %s\n' "$path" >&2
      exit "$status"
    fi
  fi
  printf 'Protected path %s: %s\n' "$path" "$reason" >&2
  blocked=1
done <<EOF
$rules
EOF

if [ "$blocked" -ne 0 ]; then
  printf '%s\n' 'Commit blocked: remove the protected-path changes from the staging area.' >&2
fi
exit "$blocked"
