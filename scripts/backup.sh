#!/usr/bin/env bash
set -euo pipefail

# Nightly encrypted PostgreSQL backup script (19_OPERATIONS_AND_MAINTENANCE_GUIDE)
BACKUP_DIR="${BACKUP_TARGET:-./backups}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
FILENAME="dietdesk_${TIMESTAMP}.sql.gz.enc"
mkdir -p "$BACKUP_DIR"

if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
  echo "ERROR: BACKUP_PASSPHRASE is not set." >&2
  exit 1
fi

docker compose -f docker/compose.yml exec -T db pg_dump -U dietdesk -d dietdesk \
  | gzip \
  | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -out "${BACKUP_DIR}/${FILENAME}"

echo "Encrypted backup created: ${BACKUP_DIR}/${FILENAME}"
find "$BACKUP_DIR" -name "dietdesk_*.sql.gz.enc" -mtime +30 -delete
