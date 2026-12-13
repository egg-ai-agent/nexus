#!/bin/sh
# Initramfs component. Caller supplies /dev, /sys, and an empty tmpfs /run.
# Install layout is trusted boot-image data, never read from the command line.
set -eu
PATH=/bin:/sbin
umask 077

locked() {
    printf '%s\n' 'NEXUS BOOTGUARD' 'SYSTEM VOLUME LOCKED' 'INSERT AN AUTHORISED USB KEY'
}

# The system disk must be the dedicated virtio disk, not the ESP or USB media.
# Match its fixture serial and LUKS UUID; letter order is not a binding.
mapping=/dev/mapper/nexus-root
key_mount=/run/bootguard-key
if ! IFS= read -r expected_uuid < /etc/bootguard-root.uuid; then
    locked
    exit 1
fi
case "$expected_uuid" in
    ????????-????-????-????-????????????) ;;
    *) locked; exit 1 ;;
esac
mkdir -p "$key_mount"

try_usb() {
    entry=$1
    name=${entry##*/}
    device="/dev/$name"
    [ -b "$device" ] || return 1
    ancestry=$(readlink -f "$entry") || return 1
    case "$ancestry" in
        */usb[0-9]*/*) ;;
        *) return 1 ;;
    esac

    mount -t vfat -o ro,nodev,nosuid,noexec,utf8 "$device" "$key_mount" 2>/dev/null || return 1
    key="$key_mount/NEXUS.KEY"
    accepted=1
    if [ -f "$key" ] && [ "$(stat -c %s "$key" 2>/dev/null)" = 32 ]; then
        if cryptsetup open --type luks2 --batch-mode --key-file "$key" \
            --keyfile-size 32 "$root" nexus-root >/dev/null 2>&1; then
            accepted=0
        else
            status=$?
            if [ "$status" -eq 2 ]; then
                printf '%s\n' 'USB KEY NOT ACCEPTED'
            else
                printf 'SYSTEM VOLUME UNAVAILABLE (cryptsetup status %s)\n' "$status"
            fi
        fi
    fi
    # Failure to release the key medium must not hand off an unlocked boot.
    if ! umount "$key_mount"; then
        if [ "$accepted" = 0 ]; then cryptsetup close nexus-root >/dev/null 2>&1 || :; fi
        exit 1
    fi
    return "$accepted"
}

shown=0
while :; do
    if [ -e "$mapping" ]; then
        locked
        exit 1
    fi
    root=
    for disk in /sys/class/block/vd*; do
        if [ -r "$disk/serial" ] && [ "$(cat "$disk/serial")" = NEXUS-FIXTURE-ROOT ]; then
            [ -z "$root" ] || { locked; exit 1; }
            root="/dev/${disk##*/}"
        fi
    done
    if [ -b "$root" ] && [ "$(cryptsetup luksUUID "$root" 2>/dev/null)" = "$expected_uuid" ]; then
        for entry in /sys/class/block/*; do
            if try_usb "$entry"; then
                [ -b "$mapping" ] || exit 1
                exit 0
            fi
        done
    fi
    if [ "$shown" = 0 ]; then
        locked
        shown=1
    fi
    sleep 1
done
