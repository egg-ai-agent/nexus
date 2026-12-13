# Phase 0–1 engineering review

This is a mock-only gate, not a release or hardware qualification. Owner review of all proposed ADRs is pending. The scaffold follows the proposed stack without accepting the appliance decisions.

## Conflicts and decisions needed

| Finding | Recommendation before dependent work |
|---|---|
| Architecture calls the custom ISO “Phase 2”; roadmap places native playback there and the ISO in Phase 8. | Use roadmap numbering: manual USB/provisioner first, ISO only as a later enhancement. |
| PRD permits explicit waivers for some P0s, roadmap requires all P0s and says security cannot be waived. “Do not claim security until verified” applies throughout. | Owner must reconcile the release criteria and define what may be waived; treat all P0s as blocking until then, with no waivers for the PRD's four protected controls. |
| UI-01/02 imply playback and phone pairing flows, but phone remote/admin ship in Phase 6 and player ships in Phase 2. | Phase 1 covers the TV journey with keyboard/HID equivalents, mock playback and nonprivileged viewing preferences only. |
| “No updates during playback unless explicitly approved” does not define who can interrupt or how to handle package health/DB compatibility after interruption. | Define a transactional update/recovery protocol and confirmation/rollback acceptance tests before Phase 7. |
| Core owns session authorization, main owns mpv lifecycle, both appear to send control. HTTP retry behavior on unavailable ranges depends on real mpv. | Phase 2 spike: declare one command authority, session disconnect/death semantics, IPC framing and auth, focus/audio ownership, range retry deadlines and orphan cleanup. |
| Health “verified” has no threshold, stale-status semantics, or consequence for already-playing streams. Allowing only WireGuard is not enough to block host UNIX sockets or overlay private services. | Define readiness/expiry and data-plane ownership, test constrained socket and DNS paths, IPv6, reload/restart, provider failures and tunnel-side private destinations on a disposable Linux VM before any real P2P. |
| Worker-only cache writes and core-owned quotas need a common reservation transaction; “stop workers” is ambiguous for entry eviction. | Specify entry leases, crash reconciliation, allocated-block accounting, disk-full and out-of-space behavior, and how offline local read access survives pressure. |
| LAN TLS fingerprint verification depends on actual browser trust UX, and viewer phone control needs a role narrower than admin. | Spike an owner-manageable CA or another trusted issuance path, token bootstrap/revoke, locked TV access, lost remote recovery and auditable privileged actions. |
| “Distributed media rights,” tracker/DNS policy, and third-party runtime licences need enforceable import/release rules. No code signing trust root or key rotation is specified. | Define rights/provenance workflow, prohibited egress and dependencies/SBOM/licence review; specify release signing, rotation, offline installation and supply-chain recovery. |

## Target discovery and evidence

| Item | Baseline from specification | Gate evidence still required |
|---|---|---|
| Development | Mac mini M4; ARM64 macOS | Developer toolchain, macOS Electron launch, and sandbox smoke. |
| Target PC | i5-6500, 8 GB, Windows 10 Pro 22H2 | Record UEFI/boot settings, live Ubuntu 24.04 amd64, thermal/stability and memory measurements. |
| GPU and TV | HD 530 expected; TV, HDMI and audio unknown | Driver, VA-API profiles, 1080p60 SDR, overscan, audio channels and resume/focus on actual display. |
| Storage and USB | 256 GB nominal SSD, 237 GB shown in Windows; USB unknown | Verify backup/restore, live-USB checksum/boot, USB capacity, disk identity, SMART and usable space **before erase**. |
| Network | Wired preferred; LAN adapter/router and VPN provider unknown | Driver and throughput, DHCP/reconnect, provider DNS/IPv6 and fail-closed acceptance in Phase 4. |
| Remote | PDP Solis 049-044 / 4724GAA, receiver unverified | Capture button and repeat behavior with actual receiver; verify compatible HID/phone fallback before purchase/release. |

No live boot, disk work, firewall changes, root setup, key handling, mpv, or real networking for P2P was performed.

## Implementation and verification — 2026-12-13

- **UI-01–04, LIB-02, REM-01:** Home, Library, Movies, Series, Search, Settings, Details and Player; conditional shelves, genre filters, series/episode navigation, on-screen search keyboard, directional controls and focus restoration. Original bundled artwork is documented in [fixture provenance](../tests/fixtures/README.md).
- **PLAY-01–03, VPN-03 (simulation only):** Local/offline browsing and in-memory resume, buffering, transport and track/volume controls, missing-source messaging and VPN-gated demo availability. No source URLs, real audio/video, credentials, persistent progress or runtime peer/tunnel access.
- **Desktop:** Built renderer on an in-memory custom origin, restricted asset types/paths, CSP with no network connections, sandbox and context isolation enabled, no renderer Node integration, permissions, downloads, external navigation or privileged app IPC. Only the verification invocation attaches a one-shot diagnostic preload; it exposes nothing to the page.
- **Toolchain:** Node 24.24.0 / npm 11.21.3, Electron 45.7.0, React 19.3.1, TypeScript 6.0.3 and Vite 8.4.2. Exact dependencies are in the npm lockfile; native Ubuntu amd64 CI is defined but not observed from this local run.

| Check on macOS ARM64 | Result |
|---|---|
| `npm ci --offline --no-audit` (after warming the cache), `npx --no-install install-electron` | Passed. npm noted the optional macOS `fsevents` lifecycle script; no additional script approval was needed. |
| `npm run lint`, `npm run typecheck`, `npm run build` | Passed. Renderer and Electron main compiled from the locked dependencies. |
| `npm test` | 9 passed across 3 suites: input geometry/mapping, runtime contracts and mock states. |
| `npm run test:e2e` | 5 passed in Chromium, including keyboard-only focus/detail/search, offline playback/resume, error/empty/VPN flows and series/filters. |
| `npm run verify:desktop` | Passed in actual Electron: sandbox and context isolation asserted from preload; page lacks Node access and the bundled React UI, stylesheet and hero art loaded. |
| Built browser preview, 1920×1080 | Visually inspected on the development machine; not TV, overscan, performance or remote-receiver acceptance. |

**Gate:** Phase 1 local automated checks passed. Phase 0 owner review and live
hardware discovery remain open. The Linux amd64 CI and physical PC/TV/remote
are not verified. This is not a release and does not advance into Phase 2.

This report records the original gate. Later Phase 2 prototypes and the
[native playback smoke runbook](runbooks/native-playback-smoke.md) are tracked
separately in the [implementation roadmap](IMPLEMENTATION.md).

**Recommended next steps:** Review the proposed ADRs and release-waiver policy;
run the native Ubuntu workflow; collect live-USB evidence and verify backups
without erasing anything. Once the owner clears the gate, spike mpv/VA-API and
window focus on the target using an original local 1080p fixture, then settle
core/playback command authority and session failure contracts before adding
persistence or native playback.
