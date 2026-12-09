#!/bin/sh
# Applies changes in config/tenants/ to the running server without dropping calls.
# Run on the server, in the project folder.
set -eu
cd "$(dirname "$0")/.."
exec docker compose exec -T asterisk cnx-reload
