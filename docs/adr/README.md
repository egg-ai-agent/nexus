# Architecture Decision Records (ADRs)

Canonical folder: `docs/adr/`. Use ADRs to preserve the reasoning behind consequential technical decisions and give coding agents durable constraints. Do not use them for ordinary bug fixes. A significant change must propose or supersede an ADR before implementation.

Number files `NNNN-short-title.md`. Status: Proposed → Accepted or Rejected; accepted → Superseded (link successor). Include date, context, decision, alternatives, consequences/tradeoffs, verification and related requirements. Record who reviewed/accepted and date. Accepted decisions are historical records: don't rewrite substantive text; add a successor with links. Update index and architecture references. All seeded ADRs are **Proposed**, not owner-approved. Hardware and security gates remain open.

| ADR | Status | Subject |
|---|---|---|
| [0001](0001-linux-appliance.md) | Proposed | Linux appliance base |
| [0002](0002-electron-native-playback.md) | Proposed | Electron and mpv |
| [0003](0003-service-boundaries.md) | Proposed | Modular service boundaries |
| [0004](0004-vpn-isolation.md) | Proposed | Fail-closed WireGuard namespace |
| [0005](0005-torrent-streaming.md) | Proposed | libtorrent and verified ranges |
| [0006](0006-storage.md) | Proposed | SQLite and bounded cache |
| [0007](0007-remote-input.md) | Proposed | Remote input and fallback |
| [0008](0008-build-deployment.md) | Proposed | Cross-platform build and deployment |
| [0009](0009-admin-security.md) | Proposed | Local-first management security |
| [0010](0010-updates-recovery.md) | Proposed | Verified updates and rollback |
| [0011](0011-mock-tv-boundary.md) | Proposed | Phase 1 mock boundary and tooling |
| [0012](0012-core-progress-storage.md) | Proposed | Core SQLite progress spike |
| [0013](0013-playback-session-authority.md) | Proposed | Core playback session authority |
| [0014](0014-private-player-bridge.md) | Proposed | Private Core-to-player bridge |
| [0015](0015-native-mpv-transport.md) | Proposed | Main-owned native mpv transport |
| [0016](0016-desktop-playback-lifecycle.md) | Proposed | Desktop playback lifecycle |
| [0017](0017-content-provider-boundary.md) | Proposed | Authorized content provider boundary |
| [0018](0018-provider-independent-wireguard-import.md) | Proposed | Provider-independent WireGuard import |
| [0019](0019-local-library-desktop-mode.md) | Proposed | Opt-in approved local library desktop mode |
| [0020](0020-offline-release-verifier.md) | Proposed | Read-only offline release bundle verification |
| [0021](0021-readonly-provisioning-preflight.md) | Proposed | Read-only provisioning host and archive preflight |
| [0022](0022-offline-apt-simulation.md) | Proposed | Offline APT dependency simulation |
| [0023](0023-verified-release-staging.md) | Proposed | Verified release staging |
| [0024](0024-sqlite-rollback-snapshots.md) | Proposed | Consistent SQLite rollback snapshots |
| [0025](0025-desktop-supervisor-lifecycle.md) | Proposed | Bounded desktop supervisor lifecycle |
| [0026](0026-graphical-viewer-user-unit.md) | Proposed | Graphical viewer user unit for rehearsal |
| [0027](0027-offline-release-manifest-authoring.md) | Proposed | Offline release manifest authoring |
| [0028](0028-amd64-viewer-package.md) | Proposed | Unsigned amd64 viewer package rehearsal |
| [0029](0029-offline-viewer-dependency-rehearsal.md) | Proposed | Offline viewer dependency closure rehearsal |
| [0030](0030-packaged-viewer-rollback-rehearsal.md) | Proposed | Offline rollback with real viewer packages |
| [0031](0031-full-disk-encryption-and-physical-usb-boot-authentication.md) | Proposed | Full-Disk Encryption and Physical USB Boot Authentication |
| [0032](0032-bootguard-uefi-prototype.md) | Proposed | BootGuard initramfs prototype in a disposable UEFI guest |
| [0033](0033-offline-content-provider-contract.md) | Proposed | Offline content-provider contract and explicit import review |
| [0034](0034-bounded-wireguard-profile-import.md) | Proposed | Bounded offline WireGuard profile import |
| [0035](0035-isolated-wireguard-packet-rehearsal.md) | Proposed | Isolated WireGuard underlay packet rehearsal |
| [0036](0036-signed-uki-secure-boot-rehearsal.md) | Proposed | Signed UKI Secure Boot rehearsal |


Use [template](TEMPLATE.md) for new decisions.
