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
if [ -f /etc/require-secure-boot ]; then
    vars=/sys/firmware/efi/efivars
    guid=8be4df61-93ca-11d2-aa0d-00e098032b8c
    read_flag() {
        dd "if=$vars/$1-$guid" bs=1 skip=4 count=1 2>/dev/null | od -An -tu1 | tr -d '[:space:]'
    }
    if ! mount -t efivarfs -o ro efivarfs "$vars" ||
        [ "$(read_flag SecureBoot)" != 1 ] || [ "$(read_flag SetupMode)" != 0 ]; then
        printf '%s\n' 'NEXUS FAILED CLOSED: SECURE BOOT NOT ENFORCED'
        while :; do sleep 60; done
    fi
    printf '%s\n' 'NEXUS SECURE BOOT ENFORCED'
fi
if ! /sbin/bootguard-unlock || [ ! -b /dev/mapper/nexus-root ]; then
    printf '%s\n' 'NEXUS FAILED CLOSED'
    while :; do sleep 60; done
fi
printf '%s\n' 'NEXUS LUKS2 MAPPING OPEN'
if [ -x /sbin/fixture-provision ]; then
    /sbin/fixture-provision || printf '%s\n' 'NEXUS FAILED CLOSED'
elif mount -t ext4 -o ro,noload /dev/mapper/nexus-root /newroot; then
    for directory in /dev /proc /sys /run; do
        mount -o move "$directory" "/newroot$directory"
    done
    exec switch_root /newroot /sbin/init
else
    printf '%s\n' 'NEXUS FAILED CLOSED'
fi
while :; do sleep 60; done
