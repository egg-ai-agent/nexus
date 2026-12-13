#!/usr/bin/env bash
# Build an isolated test initramfs and run it against private raw guest images.
set -euo pipefail
umask 077
if [[ $# != 0 || $EUID == 0 || $(uname -s) != Linux || $(uname -m) != x86_64 || ${GITHUB_ACTIONS:-} != true ]]; then
  echo 'Use the disposable Linux amd64 CI runner as an unprivileged user.' >&2
  exit 1
fi
source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
cd -- "$scratch"
kernel=${NEXUS_GUEST_KERNEL:?Missing the staged Ubuntu fixture kernel}
test -r "$kernel"
release=${kernel##*/vmlinuz-}
tree="$scratch/initramfs"
mkdir -p "$tree"/{bin,sbin,etc,proc,sys,dev,run,newroot} "$tree/lib/modules/$release"

copy_program() {
  local source=$1 destination=$2 dependency
  install -D -m 0755 "$source" "$tree/$destination"
  while IFS= read -r dependency; do
    install -D -m 0755 "$dependency" "$tree/$dependency"
  done < <(ldd "$source" | awk '$2 == "=>" && $3 ~ /^\// {print $3} $1 ~ /^\// {print $1}')
}
install -m 0755 /bin/busybox "$tree/bin/busybox"
for applet in sh mount umount mkdir sleep readlink stat switch_root dd od tr cat; do ln -s busybox "$tree/bin/$applet"; done
copy_program "$(command -v cryptsetup)" sbin/cryptsetup
copy_program "$(command -v kmod)" bin/kmod
ln -s kmod "$tree/bin/modprobe"
ln -s ../bin/kmod "$tree/sbin/modprobe"
drivers=(virtio_pci virtio_blk xhci_pci usb_storage sd_mod dm_crypt aes_generic ecb xts vfat nls_cp437 nls_iso8859-1 ext4 efivarfs)
for driver in "${drivers[@]}"; do
  dependencies=$(modprobe --set-version "$release" --show-depends "$driver")
  while read -r operation module _; do
    if [[ $operation == insmod ]]; then
      destination="$tree/lib/modules/$release/${module#*/modules/$release/}"
      case "$module" in
        *.zst)
          mkdir -p "${destination%/*}"
          zstd -q -d -f "$module" -o "${destination%.zst}"
          ;;
        *) install -D -m 0644 "$module" "$destination" ;;
      esac
    fi
  done <<< "$dependencies"
done
cp "/lib/modules/$release"/modules.{builtin,builtin.modinfo,order} "$tree/lib/modules/$release/"
depmod -b "$tree" "$release"
printf '%s\n' "${drivers[@]}" > "$tree/etc/bootguard-modules"
install -m 0755 "$source_dir/unlock-root.sh" "$tree/sbin/bootguard-unlock"
install -m 0755 "$source_dir/uefi-fixture-init.sh" "$tree/init"

truncate -s 64M root.img
head -c 32 /dev/urandom > valid.key
head -c 32 /dev/urandom > wrong.key
# This test-only KDF profile fits the guest's deliberately small RAM budget.
cryptsetup luksFormat --type luks2 --batch-mode --iter-time 250 --pbkdf-memory 32768 \
  --pbkdf-parallel 1 --key-file valid.key root.img
cryptsetup luksUUID root.img > "$tree/etc/bootguard-root.uuid"
for medium in valid wrong; do
  truncate -s 8M "$medium.img"
  mformat -i "$medium.img" ::
  mcopy -i "$medium.img" "$medium.key" ::NEXUS.KEY
done
rm -- valid.key wrong.key
pack_initramfs() {
  (cd "$tree" && find . -print0 | cpio --null -o -H newc --quiet | gzip > "$scratch/$1")
}
touch "$tree/etc/require-secure-boot"
pack_initramfs initramfs.gz
rm -- "$tree/etc/require-secure-boot"

# Only the provisioning image has mkfs, the seed filesystem, and its helper.
mkdir -p "$scratch/fixture-root"/{bin,sbin,etc,dev,proc,sys,run}
install -m 0755 /bin/busybox "$scratch/fixture-root/bin/busybox"
for applet in sh grep sleep; do ln -s busybox "$scratch/fixture-root/bin/$applet"; done
install -m 0755 "$source_dir/uefi-root-init.sh" "$scratch/fixture-root/sbin/init"
touch "$scratch/fixture-root/etc/nexus-encrypted-root-fixture"
tar -cf "$tree/fixture-root.tar" -C "$scratch/fixture-root" .
copy_program "$(command -v mkfs.ext4)" sbin/mkfs.ext4
for applet in tar sync; do ln -s busybox "$tree/bin/$applet"; done
install -m 0755 "$source_dir/uefi-fixture-provision.sh" "$tree/sbin/fixture-provision"
pack_initramfs provision.gz
source "$source_dir/fixture-secure-boot.sh"
build_secure_boot_fixture "$kernel"
python3 "$source_dir/verify-uefi.py" "$kernel"
