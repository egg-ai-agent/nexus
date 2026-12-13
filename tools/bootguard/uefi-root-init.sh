#!/bin/sh
# Stored on the encrypted fixture root, never in the normal initramfs.
set -eu
PATH=/bin
if [ "$$" -eq 1 ] && [ -b /dev/mapper/nexus-root ] &&
    [ -f /etc/nexus-encrypted-root-fixture ] &&
    grep -q ' / / ro,.* - ext4 ' /proc/self/mountinfo; then
    printf '%s\n' 'NEXUS ENCRYPTED ROOT USERSPACE'
else
    printf '%s\n' 'NEXUS FAILED CLOSED'
fi
while :; do sleep 60; done
