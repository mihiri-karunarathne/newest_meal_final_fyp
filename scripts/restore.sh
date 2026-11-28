#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: ./scripts/restore.sh <path-to-encrypted-backup.sql.gz.enc>" >&2
  exit 1
fi

BACKUP_FILE="$1"
if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
  echo "ERROR: BACKUP_PASSPHRASE is not set." >&2
  exit 1
fi

echo "Restoring DietDesk database from ${BACKUP_FILE}..."
openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$BACKUP_FILE" \
  | gunzip \
  | docker compose -f docker/compose.yml exec -T db psql -U dietdesk -d dietdesk

echo "Restore complete."
