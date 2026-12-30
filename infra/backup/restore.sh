#!/usr/bin/env bash
# Usage: restore.sh <backup.tar.age> <private-key-file> <server-url> <new-database-name>
set -euo pipefail
[[ $# -eq 4 ]] || { sed -n 2p "$0" >&2; exit 2; }
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
umask 077
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

age -d -i "$2" "$1" | tar -C "$work" -xf -
# Backups made before Milestone 3 do not carry their manifest query.
query="$work/manifest.sql"
[[ -f "$query" ]] || query="$HERE/manifest.v1.sql"
restore_into "$3" "$4" "$work/db.dump" "$work/manifest.txt" "$query"
echo "Restored and verified into database '$4'."
echo "Next: set role passwords (\\password mymoney_app), then point DATABASE_URL at it."
