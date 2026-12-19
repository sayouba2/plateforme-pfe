#!/usr/bin/env bash
set -euo pipefail
umask 077

BACKUP_DIR=/srv/pfe/backups
RETENTION_DAYS=7
install -d -m 0700 "$BACKUP_DIR"

if [[ ! -f /srv/pfe/current/compose.yml || ! -f /srv/pfe/secrets/runtime.conf ]]; then
  exit 0
fi

stamp=$(date -u +%Y%m%dT%H%M%SZ)
target="${BACKUP_DIR}/pfe-${stamp}.sql.gz"
tmp="${target}.tmp"
trap 'rm -f -- "$tmp"' EXIT

docker compose \
  --project-name pfe \
  --env-file /srv/pfe/secrets/runtime.conf \
  --file /srv/pfe/current/compose.yml \
  exec -T db pg_dump -U postgres -d pfe --no-owner --no-privileges \
  | gzip -9 > "$tmp"

test -s "$tmp"
chmod 0600 "$tmp"
mv -T -- "$tmp" "$target"

find "$BACKUP_DIR" -maxdepth 1 -type f -name 'pfe-*.sql.gz' -mtime "+${RETENTION_DAYS}" -delete
