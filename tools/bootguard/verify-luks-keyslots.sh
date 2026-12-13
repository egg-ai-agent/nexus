#!/usr/bin/env bash
# LUKS primitive rehearsal on a new regular file, never a host block device.
set -euo pipefail
umask 077
if [[ $# != 0 || $(uname -s) != Linux || $EUID == 0 ]]; then
  echo 'Run without arguments, as an unprivileged user in a disposable Linux VM.' >&2
  exit 1
fi

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
image="$scratch/root.img"
truncate -s 64M "$image"
for credential in primary backup recovery replacement wrong; do
  head -c 32 /dev/urandom > "$scratch/$credential"
done

# Reduced KDF time is for the disposable test only, not the installer policy.
cryptsetup luksFormat --type luks2 --batch-mode --iter-time 250 --key-slot 0 \
  --key-file "$scratch/primary" "$image"

accept() {
  cryptsetup open --test-passphrase --key-file "$scratch/$1" "$image"
}
reject() {
  if accept "$1" 2> "$scratch/rejection"; then
    echo "Unexpected LUKS acceptance in the $1 scenario." >&2
    exit 1
  else
    status=$?
    if [[ $status != 2 ]]; then
      cat "$scratch/rejection" >&2
      exit "$status"
    fi
  fi
}
add() {
  cryptsetup luksAddKey --batch-mode --iter-time 250 --key-file "$scratch/$1" "$image" "$scratch/$2"
}

accept primary
reject wrong
add primary backup
add backup recovery
accept backup
accept recovery
add recovery replacement
accept replacement
cryptsetup luksKillSlot --batch-mode --key-file "$scratch/recovery" "$image" 0
reject primary
accept replacement
accept backup
accept recovery
echo 'LUKS2 regular-file rehearsal passed: correct and wrong credentials, independent backup and recovery, and revocation after replacement.'
