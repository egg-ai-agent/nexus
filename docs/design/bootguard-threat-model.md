# Nexus BootGuard threat model

**Status:** proposed; no protections claimed until tested. See
[ADR-0031](../adr/0031-full-disk-encryption-and-physical-usb-boot-authentication.md).

| Scenario | Control | Residual risk |
|---|---|---|
| Offline inspection of a stolen powered-off disk | LUKS2 encloses all persistent appliance files and swap; independent random credentials | EFI code, partition metadata and LUKS2 headers are visible; encryption does not prevent deletion |
| USB impersonation, substitution or theft | Keyslot authentication, not VID/PID, label or serial; independent backup and revocation | A copied credential can work before revocation; disk plus valid key defeats possession-only authentication |
| Modified pre-boot code, arguments or alternate boot path | Enforced Secure Boot with signed UKI and constrained boot paths | Firmware compromise, untrusted enrollment authority and still-trusted obsolete images are separate risks; conventional unsigned initramfs is insufficient |
| Hostile USB key filesystem | Read-only mount with no execution, device nodes or setuid; fixed supported filesystem and bounded read; no autorun | Kernel filesystem/USB driver attack surface and hostile USB firmware remain |
| Theft or compromise after unlock | Least privilege, no hibernation, optional controlled shutdown on removal | Keys and plaintext can be resident in RAM; shutdown is not instant erasure and USB presence is not continuous cryptographic authentication |
| Lost key, old header or interrupted update | Independent recovery slot and verified offline media; update staging and known-good policy-equivalent boot image | Old headers can preserve revoked access; loss of all credentials can make data unrecoverable |
| Malicious or compromised build infrastructure | No production volume credentials in CI or build artifacts; separately controlled signing | A compromised signing authority could authorize malicious boot code that steals credentials |

Installer USB, boot-key USB, offline recovery media, the unencrypted EFI
partition, encrypted volume, and the running OS are distinct trust
boundaries. Don't record secrets, identifiers tied to credentials, or
reusable test media in evidence. A virtual test can demonstrate behavior
for its configuration but not real USB timing, firmware trust, capture
risk, or tamper resistance.
