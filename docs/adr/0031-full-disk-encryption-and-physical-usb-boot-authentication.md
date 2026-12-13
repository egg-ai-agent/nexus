# ADR-0031 — Full-Disk Encryption and Physical USB Boot Authentication

- Status: Proposed; not implemented or production-ready
- Date: 2026-12-13
- Requirements: BOOT-01, BOOT-03–05, INST-01, UPD-01
- Refines: [ADR-0001](0001-linux-appliance.md), [ADR-0008](0008-build-deployment.md), and [ADR-0010](0010-updates-recovery.md)

## Decision

**Nexus BootGuard** gates mounting the appliance system at early boot. Use
LUKS2 for all persistent appliance data, including the OS, application,
credentials, databases, logs, caches, media, backups staged on the appliance,
and swap. Keep swap inside the encrypted mapping; disable hibernation in
v1. The EFI System Partition, signed boot image, partition table, and LUKS2
header are necessarily readable offline. No appliance data or unlock
secret belongs there. Separate internal data disks must be encrypted before
use; make no claim about independently attached source media.

An installer running on the appliance generates a unique volume key via
cryptsetup and independent 256-bit random USB credentials from the OS CSPRNG
for separate LUKS2 slots. Never reuse installer media as the boot key. The
early-boot component reads only a bounded, fixed credential from candidate
USB media and submits it to cryptsetup without arguments, diagnostics,
persistent caches, or copies to the boot filesystem. The LUKS2 slot match
authorizes the credential: USB IDs and labels only locate candidates.
Neither CI nor the delivered ISO, boot partition, initramfs, logs, or
repository contains real unlock credentials. CI may generate disposable
test-only secrets at runtime without exporting them or their disk images.

A present valid key permits keyboardless startup. Otherwise show a minimal
firmware-style screen: **NEXUS BOOTGUARD / SYSTEM VOLUME LOCKED / INSERT AN
AUTHORISED USB KEY**. The root stays unmapped if authentication fails;
no shell, network service, interactive unlock prompt, or bypass is exposed.
Monitor USB arrivals and retry within the same boot where supported. The
default is ignition-only: removing the key after unlock leaves the running
system available. An opt-in policy on verified hardware uses removal of the
credential device accepted at boot to initiate one orderly shutdown after
a brief debounce; it does not abruptly close an active mapping. Resume
from suspend is not a fresh authentication: disable suspend for profiles
requiring continuous presence until it is verified separately.

## Trust, recovery and updates

Prefer UEFI Secure Boot with a trusted signed unified kernel image (UKI)
covering the kernel, initramfs and effective boot policy. Test alternate boot
paths, externally supplied kernel arguments and signed-but-obsolete images;
signature verification alone is not anti-rollback. [Stock Ubuntu Secure
Boot](https://ubuntu.com/os/docs/latest/reference/security-architecture/kernel-hardware-boundary/)
does not authenticate a conventional separate initramfs. Where the
complete chain cannot be enforced, permit only a clearly reported development
profile; do not qualify the device for production under that weaker profile.
No TPM-only, plaintext or normal-boot recovery fallback.

Keep an independent backup USB slot and an offline recovery credential in
separate custody. Use owner-controlled, verified offline recovery media,
never the locked screen, and validate replacement and backup before revoking
the old slot. Protect LUKS headers as sensitive backups and retire old copies:
a previous header and a revoked credential may still unlock data encrypted
under the same volume key. A leaked volume key or retained old-header risk
may require a new volume key and migration or reencryption, not merely slot
rotation. Recovery is unavailable if every valid credential is lost.

Investigate FIDO2 tokens supporting `hmac-secret` and [LUKS2 enrollment](https://www.freedesktop.org/software/systemd/man/255/systemd-cryptenroll.html); verify
specific token, initramfs support, enrollment/recovery and PIN/touch behavior.
Do not weaken token policy to claim unattended compatibility. Commodity
USB key files are copyable bearer credentials, not hardware attestation.
Neither USB nor LUKS protects an already unlocked compromised system, the
disk and key stolen together, or data erased by a physical attacker.
LUKS2 confidentiality alone is not full sector integrity or rollback protection.

Apply updates without changing encryption geometry or keyslots. Stage and
verify a new signed boot image before switching; keep a known-good trusted
image that enforces the same BootGuard policy. Validate locked and unlocked
boot after transitions. Never fall back to an unencrypted or shell-enabled
image. Keep signing keys separate from volume credentials.

## Acceptance

See the [installer design](../design/phase-3-appliance.md),
[threat model](../design/bootguard-threat-model.md), and
[disposable VM test plan](../runbooks/bootguard-vm-acceptance.md).
Confirm target UEFI and trust-key enrollment, USB visibility and hotplug,
pre-boot video, and shutdown behavior on the actual i5-6500 appliance.
VM results are not physical acceptance.
