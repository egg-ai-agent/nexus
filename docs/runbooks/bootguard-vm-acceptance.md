# Nexus BootGuard: disposable VM acceptance

**Full pre-boot matrix: not run.** The [UEFI unlock prototype](../adr/0032-bootguard-uefi-prototype.md)
does not start the installed OS or enforce Secure Boot. The [unprivileged Linux regression](../../tools/bootguard/verify-luks-keyslots.sh)
is only a LUKS2 keyslot test: it generates throwaway keys and creates a new
regular file, exercises authentication and rotation with cryptsetup, and
never creates a live mapping. It is not an installer.
[Ubuntu CI run #39](https://github.com/egg-ai-agent/nexus/actions/runs/49138491769/job/151157691862)
passed that isolated keyslot test for `7a3ad7a`.
[Ubuntu CI run #47](https://github.com/egg-ai-agent/nexus/actions/runs/49141131448/job/151166073013)
also passed locked boot, wrong emulated USB rejection and valid USB
hot-plug against a real LUKS2 mapping in an offline QEMU/OVMF guest. A
second guest cold booted with the valid key already attached and unlocked
without keyboard input.
[Run #49](https://github.com/egg-ai-agent/nexus/actions/runs/49142444788/job/151170260173)
then passed both paths through a read-only ext4 mount and `switch_root`
to PID 1 stored on the encrypted fixture root. A separate guest provisioned
that filesystem, and normal boot did not carry its formatting helper or
seed archive. That run did not start the appliance or enforce Secure Boot.
[Run #54](https://github.com/egg-ai-agent/nexus/actions/runs/49144570434/job/151177096216)
passed those USB-to-root paths with Secure Boot enforced under OVMF. It
also verified that firmware rejected the tampered signed UKI on the
designated EFI boot entry even with a valid emulated USB key attached.
No physical USB device or production signing key was used.
Use an isolated Ubuntu 24.04 amd64 UEFI VM with disposable virtual disks,
separate virtual installer and removable-key media, and no host storage
passthrough or shared credentials. Start with virtual USB insertion and
a virtual UEFI trust store; record precisely which firmware and USB
features are emulated. Use fresh runtime-generated test credentials, not
production tokens. Never run the installation or keyslot workflow against
a development Mac or physical target without explicit owner approval.
Verify the virtual disk identity before approving any guest erase.

| Case | Required result and evidence |
|---|---|
| No key / incorrect key / spoofed identifier | Locked screen; no decrypted mapping, root mount, service startup, shell or network login. Match the visible screen with independent guest storage and boot evidence. |
| Correct key at power-on | Root mounts only after keyslot authentication; viewer starts without keyboard input. Record latency. |
| Wrong key then valid insertion | Remains locked until a valid key arrives; continues in the same boot where supported. Record any platform that cannot hotplug before root. |
| Removal after unlock | Ignition mode keeps playing. Shutdown mode ignores unrelated removal and transient disconnects, saves playback state once and shuts down after accepted-device removal. Reboot without key remains locked. |
| Unexpected power loss | Force guest power-off during playback and, separately, during controlled shutdown. Check filesystem consistency and retained committed state after authenticated restart. No unauthenticated restart. |
| Interrupted update and rollback | Interrupt before and after boot-image selection. Boot only a verified image with the same policy; no-key and wrong-key remain locked; valid-key rollback reads compatible state. |
| Emergency recovery and rotation | Boot verified offline recovery media with independent credential. Enroll and test a replacement and backup, revoke an old slot, confirm revoked key fails against current header; verify backup custody. Test total credential loss on a separate throwaway disk. |
| Offline disk inspection | Attach a powered-off virtual disk read-only to a clean guest without keys. Inspect partition layout and search seeded non-sensitive markers; no plaintext system/media/log/swap files may be read. Public boot content is expected to be readable. |
| Boot tampering and FIDO2 | Verify modified UKI/initramfs, command-line overrides and permissive alternate entries cannot unlock under enforcement. If evaluating FIDO2, report exact model, PIN/touch, absent/invalid token, backup token, and recovery. |

Record software revision, firmware and trust mode, disk layout, key-slot
test results without key material, and observed boot/shutdown behavior.
After VM pass, repeat on the Intel i5-6500 with separate explicitly approved
test media; confirm UEFI trust, early USB ports, hotplug, display and power
transitions. Do not treat container or cryptsetup-only checks as pre-boot
acceptance.
