#!/bin/sh
# Creates a customer (GHL sub-account) file: config/tenants/<account>.conf
#   sh scripts/new-tenant.sh <account> "<customer name>" [sip_domain] [sip_port]
# <account>: 2-20 lowercase letters/digits. It appears in the customer's Zoho URLs (?account=<account>).
# Leave sip_domain out to use CENTERNEX_SIP_DOMAIN from .env.
set -eu
cd "$(dirname "$0")/.."

[ $# -ge 2 ] || { echo "usage: sh scripts/new-tenant.sh <account> \"<customer name>\" [sip_domain] [sip_port]" >&2; exit 1; }
acct=$1 name=$2 sdom=${3:-} sport=${4:-}

case "$acct" in ''|?|*[!a-z0-9]*|?????????????????????*) echo "account must be 2-20 lowercase letters/digits" >&2; exit 1 ;; esac
file="config/tenants/$acct.conf"
[ ! -e "$file" ] || { echo "$file already exists" >&2; exit 1; }

mkdir -p config/tenants
{
  echo "# Customer: $name   (see config/tenant.example.conf for the format)"
  echo "name = $name"
  if [ -n "$sdom" ]; then echo "sip_domain = $sdom"; else echo "# sip_domain = (default from .env)"; fi
  if [ -n "$sport" ]; then echo "sip_port = $sport"; fi
  echo
  echo "# extension | display name | browser password | Centernex SIP username | Centernex SIP password"
} > "$file"
chmod 600 "$file" 2>/dev/null || true

echo "Created $file"
echo "Add agents:  sh scripts/new-agent.sh $acct <ext> \"<name>\" <centernex-sip-user> '<centernex-sip-password>'"
