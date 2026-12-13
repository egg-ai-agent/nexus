#!/bin/sh
# Dedicated CI guest PID 1, not the production switch_root implementation.
set -eu
PATH=/bin:/sbin
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t devtmpfs devtmpfs /dev
mount -t tmpfs -o mode=0755 tmpfs /run
exec </dev/null >/dev/console 2>&1
if [ -d /sys/firmware/efi ]; then
    printf '%s\n' 'NEXUS UEFI FIXTURE'
else
    printf '%s\n' 'NEXUS FIXTURE NOT BOOTED VIA UEFI'
    while :; do sleep 60; done
fi
while IFS= read -r driver; do
    if ! modprobe "$driver"; then
        printf 'NEXUS FIXTURE DRIVER FAILED: %s\n' "$driver"
        while :; do sleep 60; done
    fi
done < /etc/bootguard-modules
if /sbin/bootguard-unlock && [ -b /dev/mapper/nexus-root ]; then
    printf '%s\n' 'NEXUS LUKS2 MAPPING OPEN'
else
    printf '%s\n' 'NEXUS FAILED CLOSED'
fi
while :; do sleep 60; done
