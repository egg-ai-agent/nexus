# ADR-0032 — BootGuard initramfs prototype in a disposable UEFI guest

- Status: Proposed; CI prototype only
- Requirements: BOOT-03, BOOT-05, INST-01
- Follows: [ADR-0031](0031-full-disk-encryption-and-physical-usb-boot-authentication.md)

Test the smallest real unlock path before writing the appliance installer.
Use the Ubuntu generic amd64 kernel with a dedicated initramfs and a
disposable q35/OVMF UEFI guest with no virtual NIC. The initramfs binds the
fixture's system disk by both its dedicated virtio serial and the expected
LUKS UUID, considers only USB block devices for keys, mounts them read-only
with nodev, nosuid and noexec, and passes an exact 32-byte FAT file to
cryptsetup. It does not accept arbitrary devices or shell commands from
the kernel command line. The fixture PID 1 never launches a recovery shell.
Use synthetic credentials made inside the runner's private scratch space;
do not retain its disks or make the test initramfs a release artifact.

The VM tests locked boot, rejection of an incorrect emulated USB key,
and that a correct hot-plug opens a real dm-crypt mapping without reboot.
It also checks a cold boot with the valid key already attached and no input.
An isolated provisioning boot formats only the unlocked fixture mapping
and seeds a minimal ext4 root. Later boots require USB authentication
before mounting that root read-only and handing off to its own PID 1.
The formatting helper and seed archive are absent from the normal initramfs.
This does not begin the viewer session, and direct kernel boot does not
attest Secure Boot. Do not install the fixture init
on a system. Production integration still needs the attested system-disk
binding, signed UKI and policy enforcement, encrypted installation,
recovery, and transition to graphical userspace.
