#!/bin/bash
# Lightsail "launch script" (user data): prepares a fresh Ubuntu 24.04 instance for the dialpad.
# Used automatically by deploy/lightsail-create.sh, or paste it into the Lightsail console
# under "Add launch script" when creating the instance by hand.
set -eux
export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get -y upgrade
apt-get install -y docker.io docker-compose-v2 unattended-upgrades
systemctl enable --now docker
usermod -aG docker ubuntu

install -d -o ubuntu -g ubuntu -m 750 /opt/centernex-dialpad

# Small swap file so image builds never OOM on the smaller bundles.
if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
