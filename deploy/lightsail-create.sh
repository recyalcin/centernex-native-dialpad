#!/usr/bin/env bash
# Creates the Lightsail instance, static IP and firewall rules for the dialpad.
# Needs AWS CLI v2, configured with credentials that may manage Lightsail.
#
#   REGION=us-east-1 NAME=centernex-dialpad bash deploy/lightsail-create.sh
#
# Optional:
#   BUNDLE=small_3_0           instance size (2 GB RAM). List: aws lightsail get-bundles
#   KEY_PAIR=my-key            existing Lightsail key pair (default: the region's default key)
#   ADMIN_CIDR=203.0.113.4/32  restrict SSH to your office IP (browser SSH from the console keeps working)
#   SIP_CIDRS=a.b.c.d/24,...   restrict SIP 5060/udp to Centernex's signalling IPs (ask Centernex)
#
# This creates billable AWS resources.
set -euo pipefail
cd "$(dirname "$0")/.."

REGION=${REGION:-us-east-1}
AZ=${AZ:-${REGION}a}
NAME=${NAME:-centernex-dialpad}
BUNDLE=${BUNDLE:-small_3_0}
BLUEPRINT=${BLUEPRINT:-ubuntu_24_04}
KEY_PAIR=${KEY_PAIR:-}
ADMIN_CIDR=${ADMIN_CIDR:-0.0.0.0/0}
SIP_CIDRS=${SIP_CIDRS:-0.0.0.0/0}
RTP_START=${RTP_START:-10000}
RTP_END=${RTP_END:-10999}

aws() { command aws --region "$REGION" "$@"; }
cidr_json() { printf '"%s"' "${1//,/\",\"}"; }

echo "==> Creating instance $NAME ($BLUEPRINT, $BUNDLE) in $AZ"
aws lightsail create-instances \
  --instance-names "$NAME" \
  --availability-zone "$AZ" \
  --blueprint-id "$BLUEPRINT" \
  --bundle-id "$BUNDLE" \
  --user-data file://deploy/cloud-init.sh \
  ${KEY_PAIR:+--key-pair-name "$KEY_PAIR"} >/dev/null

echo -n "==> Waiting for the instance to run"
until [ "$(aws lightsail get-instance-state --instance-name "$NAME" --query 'state.name' --output text)" = "running" ]; do
  echo -n "."; sleep 5
done
echo

echo "==> Allocating and attaching static IP $NAME-ip"
aws lightsail allocate-static-ip --static-ip-name "$NAME-ip" >/dev/null
aws lightsail attach-static-ip --static-ip-name "$NAME-ip" --instance-name "$NAME" >/dev/null
IP=$(aws lightsail get-static-ip --static-ip-name "$NAME-ip" --query 'staticIp.ipAddress' --output text)

echo "==> Setting firewall"
PORTS="[
  {\"fromPort\":22,\"toPort\":22,\"protocol\":\"tcp\",\"cidrs\":[$(cidr_json "$ADMIN_CIDR")],\"cidrListAliases\":[\"lightsail-connect\"]},
  {\"fromPort\":80,\"toPort\":80,\"protocol\":\"tcp\",\"cidrs\":[\"0.0.0.0/0\"]},
  {\"fromPort\":443,\"toPort\":443,\"protocol\":\"tcp\",\"cidrs\":[\"0.0.0.0/0\"]},
  {\"fromPort\":5060,\"toPort\":5060,\"protocol\":\"udp\",\"cidrs\":[$(cidr_json "$SIP_CIDRS")]},
  {\"fromPort\":$RTP_START,\"toPort\":$RTP_END,\"protocol\":\"udp\",\"cidrs\":[\"0.0.0.0/0\"]}
]"
aws lightsail put-instance-public-ports --instance-name "$NAME" --port-infos "$PORTS" >/dev/null

cat <<EOF

Done. Static IP: $IP

Next:
  1. DNS: create an A record  <your dialpad subdomain>  ->  $IP
  2. .env: set PUBLIC_IP=$IP and DIALPAD_DOMAIN=<your dialpad subdomain>
  3. Wait ~3 minutes for the launch script (Docker install), then:
       HOST=ubuntu@$IP KEY=~/.ssh/<lightsail-key>.pem bash deploy/push.sh
EOF
if [ "$SIP_CIDRS" = "0.0.0.0/0" ]; then
  echo "NOTE: SIP 5060/udp is open to everyone. Ask Centernex for their SIP signalling IPs and narrow it (SIP_CIDRS) when you can."
fi
