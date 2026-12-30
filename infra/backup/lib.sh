# Shared helpers. Sourced by backup.sh and restore.sh.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# db_url <server-url> <database>: the same server, another database.
db_url() {
  python3 -c 'import sys,urllib.parse as u; p=u.urlsplit(sys.argv[1]); print(u.urlunsplit(p._replace(path="/"+sys.argv[2])))' "$1" "$2"
}

# restore_into <server-url> <new-database> <dump> <expected-manifest> <manifest-query>
# createdb fails if the database exists, so a live database is never overwritten.
restore_into() {
  local server="$1" name="$2" dump="$3" expected="$4" query="$5" target actual
  target="$(db_url "$server" "$name")"
  psql "$server" -qX -v ON_ERROR_STOP=1 -f "$HERE/../db/roles.sql" >/dev/null
  createdb --maintenance-db="$server" "$name"
  pg_restore --no-owner --exit-on-error -d "$target" "$dump"
  actual="$(psql "$target" -qAtX -v ON_ERROR_STOP=1 -f "$query")"
  if ! diff <(printf '%s\n' "$actual") "$expected" >/dev/null; then
    echo "Restore check FAILED: restored data differs from the source" >&2
    return 1
  fi
  if ! grep -qx 'broken_entries 0' "$expected"; then
    echo "Restore check FAILED: the ledger has unbalanced entries" >&2
    return 1
  fi
}
