#!/bin/sh
# Generates the configuration for all tenants, then starts Asterisk.
set -eu
/usr/local/bin/genconf.sh /etc/asterisk
exec /usr/sbin/asterisk -f -U asterisk -G asterisk -vvv
