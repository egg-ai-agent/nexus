#!/bin/sh
# Included only in the provisioning guest initramfs; never in normal boot.
set -eu
PATH=/bin:/sbin
mapping=/dev/mapper/nexus-root
[ -b "$mapping" ]
mkfs.ext4 -q -F "$mapping"
mount -t ext4 -o rw "$mapping" /newroot
tar -xf /fixture-root.tar -C /newroot
sync
umount /newroot
cryptsetup close nexus-root
printf '%s\n' 'NEXUS ENCRYPTED FIXTURE ROOT PROVISIONED'
