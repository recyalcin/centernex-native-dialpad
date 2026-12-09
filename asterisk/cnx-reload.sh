#!/bin/sh
# Applies changes in config/tenants/*.conf to the running Asterisk without a restart.
# Calls in progress keep running; only added/changed/removed agents are affected.
# If the new configuration is invalid, nothing is changed.
#   docker compose exec asterisk cnx-reload
set -eu

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

if ! /usr/local/bin/genconf.sh "$tmp"; then
  echo "Nothing applied: fix the error above, the running configuration is unchanged." >&2
  exit 1
fi

cp "$tmp/pjsip.conf" "$tmp/extensions.conf" /etc/asterisk/
chown asterisk:asterisk /etc/asterisk/pjsip.conf 2>/dev/null || true

asterisk -rx "module reload res_pjsip.so" >/dev/null
asterisk -rx "module reload res_pjsip_outbound_registration.so" >/dev/null
asterisk -rx "dialplan reload" >/dev/null
sleep 2
asterisk -rx "pjsip show registrations"
