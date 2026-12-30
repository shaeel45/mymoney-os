#!/usr/bin/env bash
# Dump, test-restore, encrypt and store one backup. Fails loudly at the first problem.
#
# Required: BACKUP_DATABASE_URL  read-only role (no ?schema= parameter)
#           VERIFY_DATABASE_URL  superuser on a throwaway or local PostgreSQL
#           AGE_RECIPIENT        public key; the private key is never needed here
# Optional: BACKUP_DIR (default ./backups), RCLONE_REMOTES (space separated, e.g. "cloud:mymoney")
set -euo pipefail
: "${BACKUP_DATABASE_URL:?}" "${VERIFY_DATABASE_URL:?}" "${AGE_RECIPIENT:?}"
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
umask 077

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="${BACKUP_DIR:-backups}"
work="$(mktemp -d)"
verify_db="mymoney_verify_${stamp,,}_$$"
file="mymoney-$stamp.tar.age"
mkdir -p "$out"

cleanup() {
  dropdb --maintenance-db="$VERIFY_DATABASE_URL" --if-exists "$verify_db" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

src() { psql "$BACKUP_DATABASE_URL" -qAtX -v ON_ERROR_STOP=1 "$@"; }
run_id="$(src <<<'INSERT INTO "app"."BackupRun" ("id") VALUES (gen_random_uuid()::text) RETURNING "id";')"

# One snapshot for both the manifest and the dump, so they describe the same moment.
coproc SNAP { psql "$BACKUP_DATABASE_URL" -qAtX -v ON_ERROR_STOP=1; }
echo 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;' >&"${SNAP[1]}"
echo 'SELECT pg_export_snapshot();' >&"${SNAP[1]}"
read -r -t 60 snapshot <&"${SNAP[0]}"
cat "$HERE/manifest.sql" >&"${SNAP[1]}"
echo '\echo __END__' >&"${SNAP[1]}"
: > "$work/manifest.txt"
while read -r -t 60 line <&"${SNAP[0]}"; do
  [[ "$line" == __END__ ]] && break
  printf '%s\n' "$line" >> "$work/manifest.txt"
done
[[ "${line:-}" == __END__ ]] || { echo "Could not read the manifest" >&2; exit 1; }

pg_dump "$BACKUP_DATABASE_URL" --snapshot="$snapshot" --format=custom --schema=app --file="$work/db.dump"
snap_pid=$SNAP_PID
printf 'COMMIT;\n\\q\n' >&"${SNAP[1]}"
wait "$snap_pid"

cp "$HERE/manifest.sql" "$work/manifest.sql"
restore_into "$VERIFY_DATABASE_URL" "$verify_db" "$work/db.dump" "$work/manifest.txt" "$work/manifest.sql"

tar -C "$work" -cf - db.dump manifest.txt manifest.sql | age -r "$AGE_RECIPIENT" -o "$out/$file"
sha="$(sha256sum "$out/$file" | cut -d' ' -f1)"
size="$(stat -c %s "$out/$file")"
for remote in ${RCLONE_REMOTES:-}; do
  rclone copyto "$out/$file" "$remote/$file"
done

src -v id="$run_id" -v file="$file" -v sha="$sha" -v size="$size" <<'SQL'
UPDATE "app"."BackupRun"
   SET "finishedAt" = now(), "restoreTestedAt" = now(), "succeeded" = true,
       "fileName" = :'file', "sha256" = :'sha', "sizeBytes" = :size
 WHERE "id" = :'id';
SQL

python3 "$HERE/prune.py" "$out" ${RCLONE_REMOTES:-}
echo "Backup OK: $out/$file (restore-tested)"
