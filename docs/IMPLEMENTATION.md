# Nexus — Implementation roadmap

Each phase is a small reviewable pull request or series. Record actual commands, output, test evidence, ADR changes, risks and next step. Do not mark a phase complete from generated code alone. P0 requirement IDs refer to PRD. No untested appliance release.

| Phase | Work | Exit gate |
|---|---|---|
| 0 — Discovery | Establish Git repo and CI skeleton; record host specs, backups, USB capacity, TV/audio, network, GPU profiles, remote receiver availability; validate architecture ADRs; choose dependency versions after spikes. | Owner reviewed baseline; missing hardware explicitly tracked. Live Linux boot and hardware test on target before erase. |
| 1 — UI scaffold | React/Electron with mock library, mock VPN, typed contracts, focus engine, design tokens, all key TV screens, error/empty states. | Unit/E2E tests for directional focus, back, keyboard, offline and mocked playback; Electron sandbox verified. No real torrent. |
| 2 — Core + native player | SQLite migrations, local library, progress, mpv lifecycle/IPC, actual local fixture playback, core socket. | 1080p playback and audio/subtitle/seek/resume tests on PC; focus restored; codec diagnostics. |
| 3 — OS appliance | Encrypted Ubuntu install, BootGuard early-boot USB auth and offline recovery, viewer session, auto-start and systemd. | Pass BootGuard in disposable VMs and on approved physical target; verified USB/manual install, owner disk confirmation, 10 boot trials and process kill recovery; documented rollback. |
| 4 — Network security | WireGuard namespace, root helper, nftables, DNS/IPv6 handling, health and failure tests with synthetic traffic. | Packet capture confirms zero direct worker traffic under failure cases; no worker access to host DNS/proxy; review privileges. Blocking gate before real P2P. |
| 5 — Authorised P2P | Python libtorrent worker, verified range bridge, scheduling, bounded cache, source import, state machine. | Controlled licensed fixture start/seek/stall/stop, upload limits, disk full, bad paths, restart and VPN failure; repeat phase 4 tests with worker. |
| 6 — Remote and admin | Test PDP model with confirmed receiver candidate, configurable mappings, phone fallback, paired LAN TLS admin, settings and diagnostics. | Real sofa remote input passes navigation and playback; failed PDP support disclosed; auth/CSRF, privilege and pairing tests pass. |
| 7 — Release | Signed amd64 packages, reproducible CI, update/backup/rollback, runbooks, physical acceptance. | All P0 release gates and security requirements pass; signed artifact verified; target test report and known issues reviewed. |
| 8 — Enhancements | Custom ISO, metadata integration, browser direct play, next episode, watchlist, conditional 4K, private remote access. | New ADRs and acceptance criteria; no regression of core security. |

## Completion against the v1 gates

**Current position: Phase 1 passed locally; Phase 2 is in progress.** The
mock TV demo is usable. This is not yet a local-media appliance or a v1
release candidate. Phase rows are gates, not equal units of effort.

| Phase | State and remaining evidence | Cross-reference |
|---|---|---|
| 0 — Discovery | Repository and CI are set up. Owner review and non-destructive live-USB discovery on the physical target are still open. | [Baseline review](PHASE-0-1.md), [ADR-0001](adr/0001-linux-appliance.md), INST-01 |
| 1 — UI scaffold | Local Electron sandbox and keyboard journeys passed. This verifies the mock boundary, not real playback, remote hardware or production VPN behavior. | [Phase 1 test evidence](PHASE-0-1.md#implementation-and-verification--2026-12-13), [ADR-0011](adr/0011-mock-tv-boundary.md), UI-01–04 |
| 2 — Core + native player | Opt-in approved local library, authenticated supervisor handoff, Core playback/persistence, track selection and tile-focus restoration are implemented in software. Real-mpv Ubuntu smoke passed for `79250f1`; physical decode, sound/subtitle rendering, and window-manager focus handoff are pending. Production cross-account permissions belong to appliance provisioning. | [Playback and service boundaries](ARCHITECTURE.md#3-components-and-interfaces), [local library](runbooks/local-library.md), [native smoke](runbooks/native-playback-smoke.md), [ADR-0019](adr/0019-local-library-desktop-mode.md), LIB-01/02, PLAY-01/02/04 |
| 3–4 — Appliance and isolation | Offline verification, planning, verified staging, SQLite state snapshots, synthetic rollback and the unsigned viewer package and offline container install rehearsals are implemented. Installed VM, production service recovery and fail-closed packet capture remain open. | [Phase 3 design](design/phase-3-appliance.md), [offline rehearsal](runbooks/rehearse-offline-viewer.md), [rollback rehearsal](runbooks/state-snapshot-and-rollback.md), [ADR-0004](adr/0004-vpn-isolation.md), BOOT-01/02, INST-01, VPN-01–03 |
| 5–6 — Authorized P2P, remote and admin | Not started. Requires the Phase 4 gate before P2P, plus verified range/cache behavior, physical remote testing and authenticated administration. | [ADR-0005](adr/0005-torrent-streaming.md), [ADR-0007](adr/0007-remote-input.md), [ADR-0009](adr/0009-admin-security.md), PLAY-03, SRC, CACHE, REM, ADM |
| 7 — Release | Not started. Signed amd64 artifacts, rollback/recovery, update tests, and physical performance and acceptance evidence are still required. | [PRD performance and acceptance](PRD.md#7-non-functional-targets), [ADR-0008](adr/0008-build-deployment.md), [ADR-0010](adr/0010-updates-recovery.md), INST-01, UPD-01 |

Phase 8 is post-v1. See [PRD release acceptance](PRD.md#9-release-acceptance)
and the [waiver-policy finding](PHASE-0-1.md#conflicts-and-decisions-needed):
owner reconciliation is pending; do not count an unverified P0 as complete.
The owner deferred the physical discovery and playback work; the gates remain
open while hardware-independent development continues.

## Initial agent deliverables

Phase 0/1: monorepo scaffold, shared schema, original mock library, TV routes, keyboard focus tests, mock player and VPN state, desktop security configuration, README with dev commands, CI workflow for lint/typecheck/test/build. Keep mocked status clearly marked in development; production cannot render verified state from mock. No root commands, real credentials or disk modification on Mac. Do not invent completed hardware test reports.

## Phase 2 checkpoint — Core persistence spike

[ADR-0012](adr/0012-core-progress-storage.md) proposes the Node SQLite binding
and a Core-owned progress store for PLAY-02 and BOOT-02. On macOS ARM64 with
Node 24.24.0, lint and typecheck passed, and `npm test` passed 15 tests,
including 6 SQLite cases (restart, completion, validation, database identity,
forward-version rejection and migration rollback). The TV build, 5 browser
journeys and Electron sandbox check also passed; the demo remains unchanged.

[ADR-0013](adr/0013-playback-session-authority.md) proposes the in-process
playback lease and sequenced progress reporting. On the same toolchain,
lint, typecheck, build, Electron sandbox, 21 unit/integration tests, and
5 browser journeys passed. Six additional tests cover exclusive playback,
stale reports, final saves, failed-write retry, crash recovery, and validation.

[ADR-0014](adr/0014-private-player-bridge.md) prototypes the private,
authenticated player socket. The six real-socket tests cover authentication,
competing connections, stream framing, stale ownership, redacted write failure,
disconnect recovery and cleanup. On macOS ARM64, lint, typecheck, build,
Electron sandbox, 27 unit/integration tests and 5 browser journeys passed.

[ADR-0015](adr/0015-native-mpv-transport.md) adds a desktop-side native mpv
adapter. Its eight tests use a real subprocess and inherited descriptor,
with a protocol double in place of the decoder. They cover file readiness,
resume/seek, pause and track commands, out-of-order replies, EOF, malformed
traffic and bounded shutdown. No mpv executable was available on the Mac.

[ADR-0016](adr/0016-desktop-playback-lifecycle.md) combines the authenticated
Core bridge, SQLite progress, and the native adapter in a desktop lifecycle
prototype. Six additional integration cases cover persisted resume, periodic
and final writes, EOF, disconnect, failed launch/write, and authentication.
On macOS ARM64, lint, typecheck, build, Electron sandbox, 41 unit/integration
tests and 5 browser journeys passed. Playback was exercised with a protocol
double, not a real decoder.

The opt-in [native smoke runbook](runbooks/native-playback-smoke.md) now
provides a target command to check playback motion, seek, and resume through
Core. On macOS ARM64, 43 unit/integration tests and 5 browser journeys passed,
along with lint, typecheck, both builds and the Electron sandbox smoke.
The native harness used a protocol double, not real decoding.

The Ubuntu 24.04 workflow now has a separate real-mpv job that generates
the reference fixture and checks 1920×1080 H.264, playback motion, seek,
and resume. Its shell blocks and both TypeScript builds passed locally,
along with lint, typecheck, 44 unit/integration tests, 5 browser journeys,
and the Electron sandbox check. The new real-mpv CI result is not recorded;
virtual-display CI is not a substitute for target acceptance.

The default TV demo still uses mocks. [ADR-0019](adr/0019-local-library-desktop-mode.md)
adds a separate [approved local library mode](runbooks/local-library.md).
The Section 2 exit gate remains open: run the native probe and local library
on the target, then record real focus handoff, audio/subtitles and codec
diagnostics.

## Required runbooks before v1

Install/backup, recovery login, update/rollback, VPN setup and leak verification, remote pairing and input diagnostics, storage cleanup, codec troubleshooting, admin reset and credential rotation. Include actual tested commands, architecture and OS version, expected output and failure handling.

## BootGuard delivery and validation

[ADR-0031](adr/0031-full-disk-encryption-and-physical-usb-boot-authentication.md)
adds a Phase 3 production gate. First validate an isolated LUKS2 key lifecycle
on a disposable virtual disk. Next implement and test signed early boot,
USB retry without a shell, offline enrollment/recovery, and removal policies
in an amd64 UEFI VM. Then verify the reference firmware, ports, and display
under the [BootGuard acceptance matrix](runbooks/bootguard-vm-acceptance.md).
The existing package and container rehearsals do not qualify. Do not modify
the physical target or the development Mac for these tests.

The [UEFI unlock prototype](adr/0032-bootguard-uefi-prototype.md) exercises
the initramfs credential path separately from production installation and
the graphical session. Use the [physical acceptance checklist](runbooks/physical-acceptance.md)
to track device-only release gates independently of software and VM work.

Independent software work includes the
[offline WireGuard importer](adr/0034-bounded-wireguard-profile-import.md)
and the [packaged graphical service rehearsal](runbooks/graphical-viewer-vm.md).
Importing a profile does not activate a tunnel. The graphical job uses an
isolated X server and a playback protocol double, not a real login or TV.
The [offline provider catalog](adr/0033-offline-content-provider-contract.md)
validates authorised imports and fixture discovery separately from transfer.
The [synthetic tunnel lab](adr/0035-isolated-wireguard-packet-rehearsal.md)
exercises a private WireGuard underlay with packet capture and failure
injection. Neither makes a real peer or VPN connection.

The TV renderer supports session-scoped aliases for directions, Select
and Back while preserving default keyboard controls and text entry.
These are software-only mappings; receiver compatibility, persistence
across app restarts and paired phone input remain open (REM-01/02).

[Run #45](https://github.com/egg-ai-agent/nexus/actions/runs/49140506593)
passed the network lab (no unexpected IP frames during the synthetic
capture) and the packaged graphical test (normal sandbox, final SQLite
checkpoint, automatic restart and resume after an injected crash). It
did not pass the UEFI unlock check. [Run #47's UEFI job](https://github.com/egg-ai-agent/nexus/actions/runs/49141131448/job/151166073013)
passed both hot-plug unlock after a failed attempt and keyboardless cold
unlock in QEMU. [Run #49](https://github.com/egg-ai-agent/nexus/actions/runs/49142444788)
passed handoff to read-only encrypted fixture userspace after the same USB
checks. [Run #54's UEFI job](https://github.com/egg-ai-agent/nexus/actions/runs/49144570434/job/151177096216)
repeated those checks with Secure Boot enforced and confirmed firmware
rejected a tampered signed UKI. A full encrypted Ubuntu installation,
graphical handoff in the same guest and production signing remain open.
Local verification passed 165 unit
and integration tests (4 Linux-only skipped) and all 6 browser journeys.

## Release checklist

- [ ] BootGuard VM and physical acceptance passed, with encrypted layout, locked boot, authenticated recovery and policy-preserving rollback.

- [ ] Hardware evidence and performance targets recorded.
- [ ] All P0 criteria tested; explicit owner review of exceptions; security gates cannot be waived.
- [ ] No real credentials, source indexes, private paths or device identifiers in repo/artifacts.
- [ ] VM install and actual PC install/recovery verified.
- [ ] Packet capture and isolation evidence reviewed.
- [ ] Remote/phone input and TV playback passed.
- [ ] Offline, disk-full, crash, update and rollback tested.
- [ ] Dependency licences, SBOM, signed manifest and release checksums reviewed.
- [ ] README and runbooks usable from clean Mac and target PC.

## Target-independent work and evidence

- [GitHub Actions run #10, native-playback](https://github.com/egg-ai-agent/nexus/actions/runs/49124541723/job/151113202435)
  succeeded in 40 s for `79250f1` on Ubuntu 24.04 amd64, following the
  [initial successful run #8](https://github.com/egg-ai-agent/nexus/actions/runs/49123080978/job/151108587465).
  The job checks H.264/1080p, advancement, seek and resume with real mpv
  under Xvfb and null audio (PLAY-01/02/04). The public summary confirms
  success; step logs and position measurements require sign-in.
- [Run #10, tv-scaffold](https://github.com/egg-ai-agent/nexus/actions/runs/49124541723/job/151113202166)
  succeeded in 57 s and included both Electron smoke commands, including
  the approved local desktop focus test (LIB-01/02, UI-01). These jobs do
  **not** verify the physical PC, VA-API, sound, subtitle rendering, or
  production window-manager focus.
- **Local software evidence:** approved-root canonical containment, private
  supervisor bootstrap, session lifecycle, redacted errors, durable SQLite
  resume, audio/subtitle commands and tile-focus restoration were exercised
  on macOS ARM64. `npm test` passed 46 tests; Playwright passed 6 journeys.
  Lint, typecheck, both builds, and both sandbox smoke commands passed.
  The [local desktop smoke](runbooks/local-library.md) uses actual Electron
  and an mpv protocol double; do not infer hardware results.
- [Live USB discovery](runbooks/live-usb-discovery.md) is ready for the owner
  and remains unrun. [Phase 3 design](design/phase-3-appliance.md) covers
  identities, setup ordering, rollback and VM acceptance.
- Independent work: the [read-only signed artifact verifier](runbooks/offline-release-verification.md)
  checks Ed25519 signatures, strict manifest metadata and SHA-256 integrity.
  The [manifest authoring tool](runbooks/author-release-manifest.md) renders
  deterministic unsigned bytes from an exact package inventory, without
  accessing signing keys.
  The [host preflight](runbooks/provisioning-preflight.md) checks Ubuntu
  24.04 amd64, staging bytes, and signed archive metadata. Local verification:
  57 tests passed (one Linux-only Debian archive case skipped on macOS),
  6 browser journeys, lint, typecheck, both builds and both Electron checks.
  The [offline provisioning simulation](runbooks/offline-provisioning-plan.md)
  uses signed local archives and a private package-status snapshot. The local
  regression suite passed 60 tests and 6 browser journeys; two Linux-only
  package tests run in Ubuntu CI. The [verified staging command](runbooks/stage-verified-release.md)
  rechecks an independent copy before publication and supports identical
  reapply. On macOS ARM64, 66 tests passed (2 Linux-only cases skipped),
  plus 6 browser journeys, lint, typecheck, both builds and both Electron
  checks. The [state snapshot command and synthetic rollback rehearsal](runbooks/state-snapshot-and-rollback.md)
  add independently verified SQLite copies and recovery to a new path.
  Local verification passed 70 tests and 6 browser journeys, along with lint,
  typecheck, both builds and both Electron checks. Three Linux-only cases
  are configured in Ubuntu CI. The [desktop supervisor lifecycle](adr/0025-desktop-supervisor-lifecycle.md)
  adds readiness acknowledgement and bounded grace for the final checkpoint
  before process termination. Local verification then passed 75 tests,
  6 browser journeys, builds, lint, typecheck and both Electron checks.
  The [graphical viewer service renderer](runbooks/graphical-viewer-vm.md)
  provides a same-user unit for VM rehearsal. The dedicated Ubuntu
  [viewer-lifecycle CI job](https://github.com/egg-ai-agent/nexus/actions/runs/49131214324/job/151134516244)
  passed on Ubuntu for `c3c19a1`. It uses temporary user-manager links, a synthetic
  graphical target, and a desktop protocol double to test the DISPLAY
  guard, session-bound shutdown, and the start-rate limit. It does not
  validate a real graphical login or the physical target. The [unsigned
  viewer package build](runbooks/build-viewer-package.md) adds a pair of
  same-input archive builds and an extraction-only smoke check to Ubuntu
  CI (INST-01, UPD-01). On macOS ARM64, 87 unit/integration tests passed
  (4 Linux-only skipped), plus 6 browser journeys, lint, typecheck, both
  builds and both Electron smoke checks. [Run #28](https://github.com/egg-ai-agent/nexus/actions/runs/49132834225)
  passed the archive comparison, extracted Electron smoke, and the separate
  real-mpv and viewer-lifecycle jobs. The [offline dependency rehearsal](runbooks/rehearse-offline-viewer.md)
  passed in [run #33](https://github.com/egg-ai-agent/nexus/actions/runs/49135260480/job/151147434385):
  the unsigned viewer alone was rejected, the complete archive set installed
  on a clean network-disabled Ubuntu 24.04 amd64 container, and reapply left
  dpkg status unchanged (INST-01, UPD-01). The
  [packaged rollback rehearsal](adr/0030-packaged-viewer-rollback-rehearsal.md)
  passed in [run #35](https://github.com/egg-ai-agent/nexus/actions/runs/49136953054/job/151152808469):
  viewer upgrade and downgrade left other packages unchanged; the recovered
  database retained the 3,000 ms checkpoint while live progress stayed at
  7,000 ms. Local verification passed 91 unit and integration tests
  (4 Linux-only skipped), 6 browser journeys, lint,
  typecheck, both builds, and both Electron smoke checks. This does not
  validate an installed graphical VM or physical hardware. Next, rehearse
  real session activation, install/reapply and service recovery in an amd64 VM;
  design provider contracts with synthetic inputs; design namespace negative
  tests and packet-capture evidence using synthetic traffic only. Keep physical
  boot/delete confirmation, GPU/audio/remote, and fail-closed acceptance open.
