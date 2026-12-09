#!/bin/sh
# Adds an agent to a customer with a freshly generated dialpad password.
#   sh scripts/new-agent.sh <account> <extension> "<display name>" <centernex-sip-user> '<centernex-sip-password>'
# Prints the login details to hand to the agent. Apply with: sh scripts/apply.sh
set -eu
cd "$(dirname "$0")/.."

[ $# -eq 5 ] || { echo "usage: sh scripts/new-agent.sh <account> <ext> \"<name>\" <centernex-sip-user> '<centernex-sip-password>'" >&2; exit 1; }
acct=$1 ext=$2 name=$3 cuser=$4 cpass=$5
file="config/tenants/$acct.conf"

[ -f "$file" ] || { echo "$file not found; create the customer first: sh scripts/new-tenant.sh $acct \"<name>\"" >&2; exit 1; }
case "$ext" in ''|*[!0-9]*) echo "extension must be digits" >&2; exit 1 ;; esac
case "$name$cuser$cpass" in *'|'*) echo "values cannot contain '|'" >&2; exit 1 ;; esac
if grep -Eq "^[[:space:]]*${ext}[[:space:]]*\|" "$file"; then
  echo "extension $ext already exists for $acct" >&2; exit 1
fi

# 24 chars from a URL-safe alphabet (no '|' or ';').
bpass=$(LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 24)

printf '%s | %s | %s | %s | %s\n' "$ext" "$name" "$bpass" "$cuser" "$cpass" >> "$file"
chmod 600 "$file" 2>/dev/null || true

echo "Added $name to $acct."
echo "  Dialpad login -> account: $acct   extension: $ext   password: $bpass"
echo "Apply with: sh scripts/apply.sh"
