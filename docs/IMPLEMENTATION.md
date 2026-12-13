# Nexus — Implementation roadmap

Each phase is a small reviewable pull request or series. Record actual commands, output, test evidence, ADR changes, risks and next step. Do not mark a phase complete from generated code alone. P0 requirement IDs refer to PRD. No untested appliance release.

| Phase | Work | Exit gate |
|---|---|---|
| 0 — Discovery | Establish Git repo and CI skeleton; record host specs, backups, USB capacity, TV/audio, network, GPU profiles, remote receiver availability; validate architecture ADRs; choose dependency versions after spikes. | Owner reviewed baseline; missing hardware explicitly tracked. Live Linux boot and hardware test on target before erase. |
| 1 — UI scaffold | React/Electron with mock library, mock VPN, typed contracts, focus engine, design tokens, all key TV screens, error/empty states. | Unit/E2E tests for directional focus, back, keyboard, offline and mocked playback; Electron sandbox verified. No real torrent. |
| 2 — Core + native player | SQLite migrations, local library, progress, mpv lifecycle/IPC, actual local fixture playback, core socket. | 1080p playback and audio/subtitle/seek/resume tests on PC; focus restored; codec diagnostics. |
| 3 — OS appliance | Ubuntu install and idempotent provisioning, viewer session, auto-start, systemd, logs, recovery account. | Verified USB/manual install, owner disk confirmation, 10 boot trials and process kill recovery; documented rollback. |
| 4 — Network security | WireGuard namespace, root helper, nftables, DNS/IPv6 handling, health and failure tests with synthetic traffic. | Packet capture confirms zero direct worker traffic under failure cases; no worker access to host DNS/proxy; review privileges. Blocking gate before real P2P. |
| 5 — Authorised P2P | Python libtorrent worker, verified range bridge, scheduling, bounded cache, source import, state machine. | Controlled licensed fixture start/seek/stall/stop, upload limits, disk full, bad paths, restart and VPN failure; repeat phase 4 tests with worker. |
| 6 — Remote and admin | Test PDP model with confirmed receiver candidate, configurable mappings, phone fallback, paired LAN TLS admin, settings and diagnostics. | Real sofa remote input passes navigation and playback; failed PDP support disclosed; auth/CSRF, privilege and pairing tests pass. |
| 7 — Release | Signed amd64 packages, reproducible CI, update/backup/rollback, runbooks, physical acceptance. | All P0 release gates and security requirements pass; signed artifact verified; target test report and known issues reviewed. |
| 8 — Enhancements | Custom ISO, metadata integration, browser direct play, next episode, watchlist, conditional 4K, private remote access. | New ADRs and acceptance criteria; no regression of core security. |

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

The TV demo still uses mocks. Next: run the native probe on the target,
then wire trusted supervisor credential and source delivery and verify
focus handoff, audio/subtitles and codec diagnostics. The Phase 2 exit gate
remains open.

## Required runbooks before v1

Install/backup, recovery login, update/rollback, VPN setup and leak verification, remote pairing and input diagnostics, storage cleanup, codec troubleshooting, admin reset and credential rotation. Include actual tested commands, architecture and OS version, expected output and failure handling.

## Release checklist

- [ ] Hardware evidence and performance targets recorded.
- [ ] All P0 criteria tested; explicit owner review of exceptions; security gates cannot be waived.
- [ ] No real credentials, source indexes, private paths or device identifiers in repo/artifacts.
- [ ] VM install and actual PC install/recovery verified.
- [ ] Packet capture and isolation evidence reviewed.
- [ ] Remote/phone input and TV playback passed.
- [ ] Offline, disk-full, crash, update and rollback tested.
- [ ] Dependency licences, SBOM, signed manifest and release checksums reviewed.
- [ ] README and runbooks usable from clean Mac and target PC.
