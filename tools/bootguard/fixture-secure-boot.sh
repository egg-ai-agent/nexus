#!/usr/bin/env bash
# Sourced only by the guarded CI harness, from its private scratch directory.
build_secure_boot_fixture() {
  local kernel=$1 role owner
  owner=306e8c1f-7cd3-4abd-a542-78cc3f73135a
  for role in pk kek db; do
    openssl req -new -x509 -newkey rsa:2048 -nodes -sha256 -days 2 \
      -subj "/CN=Nexus CI fixture $role/" -keyout "$role.key" -out "$role.crt" 2>/dev/null
  done
  virt-fw-vars -i /usr/share/OVMF/OVMF_VARS_4M.fd -o enrolled.fd \
    --set-pk "$owner" pk.crt --add-kek "$owner" kek.crt --add-db "$owner" db.crt --sb
  /usr/lib/systemd/ukify build --linux="$kernel" --initrd=initramfs.gz \
    --stub=/usr/lib/systemd/boot/efi/linuxx64.efi.stub \
    --cmdline='console=ttyS0,115200 loglevel=4' \
    --secureboot-private-key=db.key --secureboot-certificate=db.crt --output=trusted.efi
  sbverify --cert db.crt trusted.efi
  rm -- pk.key kek.key db.key

  # Change one byte in the signed policy section without removing the signature.
  python3 - <<'PY'
import struct
from pathlib import Path

image = bytearray(Path("trusted.efi").read_bytes())
pe, = struct.unpack_from("<I", image, 0x3C)
assert image[pe:pe + 4] == b"PE\0\0"
count, = struct.unpack_from("<H", image, pe + 6)
optional_size, = struct.unpack_from("<H", image, pe + 20)
table = pe + 24 + optional_size
for offset in range(table, table + 40 * count, 40):
    if image[offset:offset + 8].rstrip(b"\0") == b".cmdline":
        size, start = struct.unpack_from("<II", image, offset + 16)
        assert size and image[start:start + 8] == b"console="
        image[start] ^= 1
        Path("tampered.efi").write_bytes(image)
        break
else:
    raise SystemExit("No signed kernel command-line section in the fixture")
PY
  if sbverify --cert db.crt tampered.efi; then
    echo 'The tampered fixture unexpectedly still verifies.' >&2
    return 1
  fi

  for role in trusted tampered; do
    truncate -s 100M "$role.esp"
    sgdisk --clear --new=1:2048:+96M --typecode=1:ef00 "$role.esp" >/dev/null
    truncate -s 96M "fat.img"
    mformat -i fat.img -F ::
    mmd -i fat.img ::EFI ::EFI/BOOT
    mcopy -i fat.img "$role.efi" ::EFI/BOOT/BOOTX64.EFI
    dd if=fat.img of="$role.esp" bs=512 seek=2048 conv=notrunc status=none
    rm -- fat.img
  done
}
