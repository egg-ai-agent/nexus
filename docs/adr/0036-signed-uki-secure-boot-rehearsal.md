# ADR-0036 — Signed UKI Secure Boot rehearsal

- Status: Proposed; disposable CI fixture only
- Requirements: BOOT-03, BOOT-05, INST-01, UPD-01
- Follows: [ADR-0031](0031-full-disk-encryption-and-physical-usb-boot-authentication.md)
  and [ADR-0032](0032-bootguard-uefi-prototype.md)

Normal fixture boot uses a systemd-stub unified kernel image (UKI) with
embedded kernel, initramfs and command line. Sign it with an ephemeral db
key. Enroll distinct disposable PK, KEK and db certificates into fresh
OVMF variables, enable Secure Boot with SMM-protected flash, and boot the
UKI from a GPT EFI System Partition. Do not pass a host kernel, initrd,
or command line to the verification guest. Before reading a USB key,
the signed initramfs requires firmware SecureBoot=1 and SetupMode=0.

Build both positive scenarios, and a negative ESP containing a copy with a
modified signed command line. Require firmware rejection of the modified
image with a valid fixture key inserted. Keep the isolated one-time
provisioning boot separate: it uses different firmware state and its
image is not present in the protected boot path. Save no private keys,
USB key images, or boot disk artifacts from this rehearsal.

This does not enroll target firmware, prove anti-rollback, validate
trusted UKI add-ons or command-line channels in production, or sign a
deployable image. Installation, release key custody, recovery and
policy-preserving updates still need their own integration and evidence.
