#!/usr/bin/env bash
# Copies this project to the Lightsail server over SSH and (re)starts it.
#   HOST=ubuntu@203.0.113.10 KEY=~/.ssh/lightsail.pem bash deploy/push.sh
#
# Uploads .env and config/tenants/*.conf too (over SSH) when they exist locally.
# If you prefer to keep secrets only on the server, create them there instead; they are never overwritten
# by an upload that does not contain them.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${HOST:?set HOST=ubuntu@<static-ip>}"
REMOTE_DIR=${REMOTE_DIR:-/opt/centernex-dialpad}
SSH=(ssh -o StrictHostKeyChecking=accept-new ${KEY:+-i "$KEY"} "$HOST")

[ -f .env ] || echo "note: local .env not found; the server's existing copy will be used"
ls config/tenants/*.conf >/dev/null 2>&1 || echo "note: no local config/tenants/*.conf; the server's existing customers will be used"

echo "==> Uploading to $HOST:$REMOTE_DIR"
tar --exclude=.git --exclude=node_modules -czf - . | "${SSH[@]}" "mkdir -p '$REMOTE_DIR' && tar -xzf - -C '$REMOTE_DIR'"

echo "==> Starting"
"${SSH[@]}" bash -s -- "$REMOTE_DIR" <<'REMOTE'
set -euo pipefail
cd "$1"
chmod 600 .env config/tenants/*.conf 2>/dev/null || true
[ -f .env ] || { echo "ERROR: $1/.env missing (copy .env.example and fill it in)"; exit 1; }
ls config/tenants/*.conf >/dev/null 2>&1 || { echo "ERROR: no customers in $1/config/tenants (sh scripts/new-tenant.sh)"; exit 1; }
grep -q '^PUBLIC_IP=..*' .env || { echo "ERROR: PUBLIC_IP is empty in .env"; exit 1; }
# Recreates containers only if the image or compose settings changed; otherwise calls keep running.
docker compose up -d --build
sleep 5
docker compose ps
echo
# Apply customer/agent changes live (no restart).
docker compose exec -T asterisk cnx-reload
REMOTE
