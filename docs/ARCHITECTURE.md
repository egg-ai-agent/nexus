# Nexus — Technical Architecture

**Version:** 0.1 · Proposed · 2026-12-11

## 1. Architectural principles

Local-first; least privilege; fail closed for P2P; direct play over transcoding; bounded resources; independently replaceable modules; explicit contracts; no secrets in releases; reproducible builds; tested rollback. Prefer existing maintained OS components to custom infrastructure. The architecture is a proposed baseline, not a claim of implemented security or tested hardware.

## 2. Stack and deployment topology

| Layer | Proposed implementation |
|---|---|
| OS | Ubuntu 24.04 LTS amd64, supported security updates, minimal packages |
| Display | Xorg + lightweight session/window manager (initially Openbox); LightDM dedicated unprivileged autologin; PipeWire or supported distro audio stack |
| Frontend | Electron, React, TypeScript, Vite, Tailwind CSS; original design tokens; optional Motion for restrained animation |
| Core | Node.js supported LTS, TypeScript, Fastify, SQLite with migrations; single writer |
| Player | Native mpv process via private JSON IPC socket; FFprobe for bounded local probing; Intel VA-API verified with vainfo |
| P2P | Python 3 worker using distro-compatible libtorrent 2.x bindings; capability spike required before locking version |
| Isolation | WireGuard, dedicated Linux network namespace, nftables, systemd, filesystem UNIX sockets |
| Admin | React web bundle, authenticated API, local TLS; LAN opt-in after pairing |
| Packaging | Electron .deb plus core/worker/provisioning packages, amd64 signed release manifest; USB deployment |
| Dev/CI | macOS ARM64 native UI/mock services; GitHub Actions Linux x64; QEMU amd64 VM integration; physical PC acceptance |

Pin exact versions and hashes after compatibility spike, commit lockfiles, document supported versions. Do not disable Electron sandbox to make packaging work. Use maintained distro packages where possible. Use SPDX identifiers, generate SBOM and review dependency redistribution terms (including mpv/libtorrent/Electron and codec builds).

```mermaid
flowchart TB
  R[Remote / keyboard / paired phone] --> UI[Electron TV renderer]
  UI -->|validated preload IPC| M[Electron main]
  M -->|private Unix socket| C[Core service]
  A[Admin browser] -->|LAN TLS and authenticated API| C
  C --> DB[(SQLite)]
  C --> F[Approved local library]
  C -->|session control| M
  M -->|private mpv IPC| P[mpv native player]
  P -->|loopback HTTP, session token| C
  C -->|restricted Unix socket| T[libtorrent worker in isolated namespace]
  T --> K[(Managed torrent cache)]
  T --> W[WireGuard interface only]
  W --> E[VPN endpoint via host NIC]
  E --> S[Authorised peers]
  C -->|narrow validated requests| N[Privileged network helper]
  N --> W
```

The main process owns player lifecycle and window focus; core owns library, playback session authorization and persistent state. The core never implements a torrent peer connection or arbitrary remote URL proxy. The worker is the only process executing torrent networking. Browser requests are limited to admin/core; metadata HTTPS (if enabled) is a separate host-network client and explicitly not promised VPN-protected.

## 3. Components and interfaces

### TV client

Bundled local content only; no arbitrary web navigation or remote scripts. `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, strict CSP, deny permissions/new windows by default. Expose typed narrow preload calls, validate IPC sender, schema, role and arguments. No raw fs/shell/network bindings. Load artwork via controlled core endpoint with size/type limits. Store no VPN/admin credentials in renderer. Keep logical input mapping separate from DOM focus implementation. Player window temporarily owns focus while playing; mpv input bindings or dedicated player control bridge preserve transport/back actions; return focus to selected tile on exit. Prototype a cohesive native mpv OSD (Lua local trusted scripts only); do not rely on Electron overlay working across all window systems.

### Core service

Unprivileged `nexus-core` account. Private Unix socket for desktop; separate opt-in TLS listener for LAN management, no UPnP/router port forwarding. Use typed schemas shared between renderer, API and tests. All state transitions observable. Local-only HTTP endpoint on 127.0.0.1 for mpv byte ranges, short-lived random session token, no arbitrary path or URL; reject unrecognised Host/origin as appropriate and don't log token. Revoke on stop; reject unsupported multi-range requests explicitly. Admin web is not allowed to access private desktop sockets. Core reads local media only from allowlisted directories with path containment, canonical path checks and no unsafe symlink following. Limit scanning and subprocess execution; no shell interpolation.

### Worker

Dedicated `nexus-torrent` UID with no login, root capability, host network access, or unrestricted filesystem. Worker receives only typed operations (import authorised magnet/torrent, inspect metadata, select file, create/read/stop session, stats, cleanup) over a filesystem AF_UNIX socket with strict permissions. Use socket peer identity and schema validation; bounded frame sizes and request deadlines. Core brokers byte ranges; no IP veth bridge between namespaces. Cache write access worker-only; core requests reads/cleanup through narrow protocol. No access to VPN keys or admin DB. Worker receives no host resolver or proxy access. Reject path traversal, absolute paths, device files, symlinks and malformed torrent data; cap metadata size, file count, total selected bytes, open handles, peers, rate and concurrent sessions. Initial one active torrent playback session. Disable local peer discovery and UPnP/NAT-PMP; don't add public trackers or indexes automatically. DHT/PEX policy explicit per source (private torrent restrictions respected). Validate imported tracker/web-seed schemes and prohibit access to private/loopback/link-local services and unsafe redirects; disable web seeds in v1 unless safely implemented. Explain P2P uploads; enforce configured transfer and stop policy, no unattended seeding by default. Only sources with permission to redistribute are accepted.

### Network isolation and VPN helper

Create namespace `nexus-p2p` with loopback and WireGuard interface only. Create WG interface in host namespace and move interface into isolated namespace so encrypted transport originates via host NIC, per WireGuard's namespace design [R1]. No physical NIC or veth in namespace; no host fallback route. Inside namespace configure VPN-only IPv4 default route, IPv6 through tunnel only if provider supports it; otherwise disable/block IPv6. Use private resolver config and VPN DNS, no host stub/DBus resolver; verify actual resolver behavior. nftables default-deny output/input/forward except necessary traffic over tunnel and required loopback; block unintended internal-address traffic, with explicit scoped exception for provider DNS if required. Do not grant worker `CAP_NET_ADMIN`, `CAP_NET_RAW` or namespace escape privileges. Restrict address families to required AF_UNIX/AF_INET/AF_INET6; deny access to host resolver sockets, D-Bus and general host sockets; review systemd hardening on target. A minimal root-owned helper creates interface, installs rules, validates provider profile and reports status. It cannot execute arbitrary scripts; reject WireGuard hook commands (`PreUp`, `PostUp`, `PreDown`, `PostDown`), unapproved config paths or shell input. Use validated numeric endpoint or trusted host-side endpoint resolution (provider hostname only, not torrent queries); host sees encrypted outer UDP packets, not peer destinations. Provider keys in root-readable 0600 storage, not command arguments or logs. Host updates and local management intentionally outside tunnel. No claim of anonymity.

Boot order: namespace + deny rules → VPN configured → route/DNS/probe verification → worker starts only in namespace. If tunnel missing or readiness fails, torrent remains blocked; UI/local service starts normally. Keep deny rules in place during reload/reconnect. For teardown stop worker before removing namespace; never restart worker in host namespace. Detect tunnel health using handshake plus active probe through isolated namespace (idle handshake alone insufficient). UI states: UNCONFIGURED, CONNECTING, VERIFIED, DEGRADED, BLOCKED. Data-plane isolation is independent of UI and health checks. On degraded state suspend new transfer/play requests and apply bounded buffering/recovery. Never override the block to make a test pass.

### Playback and range bridge

Core validates source, selects supported file and creates session. For local files mpv gets a validated path or session URL; torrent streams use private loopback HTTP serving only verified requested bytes. Map requested offset/length into file and piece ranges; use libtorrent piece priorities/deadlines, wait for verified pieces and bounded read alerts [R2]. Implement correct HEAD, byte range `206`, Content-Range and `416` semantics. Unavailable data waits up to bounded timeout or returns explicit retryable failure; never substitute zeros, sparse holes or advertise unavailable bytes as complete. Ensure container headers/index/tail requests supported; seek clears/reprioritises stale deadlines; stop cancels outstanding waits. Use backpressure, capped read chunks, cancel on client disconnect, and track active readers. If native mpv cannot recover gracefully from an interrupted range, restart from saved position after rebuffering. No universal stream-start promise: metadata, peers and container determine readiness. Start with authorised fixtures (faststart MP4, then MKV; test tail-index files).

Probe available decode modes on target with `vainfo`, `mpv` logs and measured dropped frames. Use hardware decode where stable, detect fallback and warn/reject incompatible media. Target 1080p H.264; test HEVC 8-bit and 4K separately. No automatic transcoding in v1. Direct playback preferred; optional browser clients later support only compatible codecs or report unsupported format. No remote scripts or untrusted subtitle execution; bounded subtitle sizes and updated media libraries.

### Storage and persistence

Use `/opt/nexus` for versioned immutable app code (root-owned); `/etc/nexus` for configuration, root-only subdirectory for keys; `/var/lib/nexus/core` for DB and metadata; `/var/cache/nexus/torrents` worker-owned; `/srv/nexus/media` managed imports; `/run/nexus` permission-separated sockets; journald with size/retention limits. Keep actual free capacity measured after install. Initial cache soft cap 100 GiB, hard cap min(configured limit, actual safe capacity); reserve at least 25 GiB or 12% of filesystem, whichever greater. Adjust after observing usable capacity; no fixed partitions for content. Account for allocated blocks plus reserved outstanding writes. Evict LRU completed/inactive unpinned entries only after stopping workers and closing readers. Never delete unmanaged source files. When no space reclaimable, refuse new session; local play stays available. Pinning checks capacity. Keep DB migrations transactional, SQLite WAL, foreign keys, busy timeout and tested online backups via SQLite backup API. Redact secrets and private source URLs from diagnostics. Backups cover DB/config, not ephemeral cache; export keys only separately with explicit encryption/consent.

## 4. Data model (initial)

| Entity | Key fields |
|---|---|
| MediaItem | id, kind(movie/series/episode), title, year, synopsis, duration, parent_id, season, episode, artwork_id |
| Source | id, media_id, kind(local/torrent), opaque locator reference, selected_file, rights_confirmed_at, codec_probe, status |
| PlaybackProgress | media_id, position_ms, duration_ms, watched, updated_at |
| PlaybackSession | id, source_id, state, token_hash, created_at, expires_at |
| CacheEntry | id, source_id, bytes_allocated, reserved_bytes, last_access, pinned, active_ref_count |
| Settings | version, typed user preferences, cache cap, language, input mapping |
| AdminSession | id, token_hash, role, expiry, revoked_at |
| UpdateHistory | version, manifest digest, status, timestamps, failure_code |

Never store provider private keys or plaintext admin passwords in SQLite. Passwords, if used, hashed via Argon2id with rate limits. Migrations numbered and tested on previous releases. SQLite identifiers are not filesystem paths.

## 5. API contract (proposed)

Version `/api/v1`, JSON schema, documented errors, idempotency for mutations where appropriate. Desktop API via private socket; LAN exposes only explicit role-authorized routes. No secret retrieval endpoint.

| Method / route | Purpose |
|---|---|
| GET /health | minimal readiness/liveness; details authenticated |
| GET /library, /library/:id | paginated browse, filters, metadata |
| POST /sources | admin import/rights confirmation; bounded payload |
| PATCH /sources/:id | admin metadata/selection change |
| POST /playback/sessions | validate and create session; typed source ID |
| POST /playback/sessions/:id/commands | typed play/pause/seek/stop/track actions |
| GET /playback/sessions/:id | state and buffered progress |
| PUT /progress/:mediaId | validate position/duration, update progress |
| GET /vpn/status | non-sensitive health fields |
| POST /admin/vpn/profile | privileged validated import, redacted result |
| GET /admin/storage | quota/reserve/current use |
| POST /admin/cache/:id/pin | pin/unpin with capacity check |
| DELETE /admin/cache/:id | confirmation + safe eviction |
| POST /admin/system/actions | allowlisted reboot/shutdown/update only, reauth |
| GET /events | authenticated bounded SSE for state updates |

Errors: stable machine code, safe message, retryable flag, request ID; e.g. VPN_BLOCKED, NO_PEERS, BUFFER_TIMEOUT, UNSUPPORTED_CODEC, STORAGE_FULL, UNAUTHORIZED. Never include shell output, key or magnet in browser error. Session state machine: CREATED → PREPARING → BUFFERING → PLAYING ↔ PAUSED/BUFFERING → STOPPED/COMPLETED/FAILED. Transitions validated; resources reclaimed after stop/failure.

## 6. Accounts, service lifecycle and admin security

System users: nexus-core, nexus-torrent, nexus-viewer (no sudo), privileged helper root, separate owner admin account. `systemd` system services for core, network and worker; session/user service or desktop session supervisor for TV and player; bounded restart backoff and recovery screen. Use watchdog only when service implements notifications. Dedicated autologin account is physical-access convenience, not an authentication boundary. No sensitive settings accessible without admin reauthentication. Use unique pairing code displayed locally, short expiry, rate limits, admin sets credential, TLS cert fingerprint verified on Mac/phone or trusted local CA installed; no instruction to blindly ignore cert warnings. Secure HttpOnly SameSite cookies, CSRF validation, origin/host allowlist, role checks, session expiry and revocation. Default loopback before pairing; bind specific LAN interface when enabled, host firewall limits local subnet; no direct WAN. Phone remote token viewer-only, explicitly paired. SSH key-only owner access, off by default or restricted to trusted LAN; disable root login. Recovery via separate admin login/local console. Threats include malicious torrent metadata, untrusted media, hostile peers, compromised renderer, LAN attacker, cache exhaustion, unsafe installer, stolen disk, supply chain. See the [BootGuard threat model](design/bootguard-threat-model.md) for stolen disks and keys, malicious boot paths, and residual physical risks.

## 7. Repo layout

```text
nexus/
  .github/copilot-instructions.md
  .github/workflows/         # CI, package, release
  apps/tv/                  # Electron main/preload/renderer
  apps/admin/               # browser management
  services/core/            # API, library, session coordinator
  services/torrent/         # Python/libtorrent worker
  packages/contracts/       # JSON schema/OpenAPI + generated types
  packages/ui/              # tokens/shared components
  packages/input/           # logical actions/focus engine
  infra/os/                 # OS provisioning, Xorg session, services
  infra/network/            # namespace, nftables, root helper
  installer/                # packages, autoinstall, ISO scripts
  tests/fixtures/           # original/licensed sample media only
  tests/integration/        # isolated network and range tests
  tests/hardware/           # manual runbooks and measured results
  docs/PRD.md
  docs/ARCHITECTURE.md
  docs/IMPLEMENTATION.md
  docs/adr/                 # immutable accepted decision history
  docs/runbooks/            # install, recovery, update, diagnostics
```

The [offline provider catalog](adr/0033-offline-content-provider-contract.md)
and [WireGuard profile importer](adr/0034-bounded-wireguard-profile-import.md)
are separate from network activation or any transfer worker. The
[isolated underlay rehearsal](adr/0035-isolated-wireguard-packet-rehearsal.md)
checks a synthetic topology, not production namespace enforcement.

## 8. Build, USB install and updates

[Nexus BootGuard](adr/0031-full-disk-encryption-and-physical-usb-boot-authentication.md)
runs before encrypted root is mounted and is independent of Core, the TV UI,
and the network. All persistent OS, app, media, cache, secret, database,
log and swap storage lives within LUKS2. The unencrypted EFI partition holds
only trusted boot content, not an unlock secret. A signed UKI is the proposed
trust boundary for the kernel, initramfs and effective boot policy.
Unverified pre-boot or recovery paths do not qualify for release.
The [UEFI CI prototype](adr/0032-bootguard-uefi-prototype.md) opens a
disposable guest mapping and hands off to read-only fixture userspace.
It does not replace the installed boot path.
The [signed UKI rehearsal](adr/0036-signed-uki-secure-boot-rehearsal.md)
tests that handoff under an isolated firmware trust store. Test keys and
firmware variables are never shipped.

BootGuard passes a narrowly scoped physical USB credential to cryptsetup;
failure keeps the mapper closed and displays the locked screen until a valid
key arrives. No general-purpose shell is available on that path. After
unlock, the OS consumes a boot-scoped device association (not the credential)
only for the optional removal shutdown policy. The separate offline recovery
path handles independent credentials and keyslots.

The [unsigned viewer package rehearsal](runbooks/build-viewer-package.md)
exercises packaging and sandboxed startup of the same-user viewer on Ubuntu
amd64 without installing it on the host. The [offline dependency rehearsal](runbooks/rehearse-offline-viewer.md)
tests install and reapply on a clean container with no networking, not the
split-account appliance deployment below.

Mac: run frontend and mocked provider interfaces; real Linux network/systemd/VA-API tests never inferred from macOS. CI uses native Linux x64 runner matching Ubuntu 24.04, pinned runtime/dependencies, lint/unit/integration tests, clean package build, SBOM, checksums and signed manifest. Signing key kept outside repo, use restricted release workflow and owner-controlled trust root. VM smoke test verified installer; manual acceptance on physical PC. Initial install: official Ubuntu amd64 USB, verify publisher checksum/signature, try live session, backup and confirm disk erase, install the LUKS2 base and enroll independent BootGuard credentials ([installer design](design/phase-3-appliance.md)), then run verified idempotent provisioning bundle from second USB/partition or LAN. Phase 8 enhancement: custom Ubuntu Autoinstall ISO with explicit interactive storage/erase confirmation and owner credential setup [R3]. Installer never contains VPN keys or default passwords; no unattended first-boot internet download of unsigned code. Test no network, wrong architecture, interrupted install, multiple disks, USB not erased accidentally. Document boot menu/UEFI and restore path. Custom logo optional after stable boot.

Updates: verified signed manifest pinned to trusted public key; stage package/version, verify hash/signature and architecture, backup DB/config, stop playback/worker safely, apply release, run migrations/health checks, restore prior binaries + compatible DB backup if health fails. Distinguish app update from OS security patching; maintenance window with explicit reboot approval. A/B OS partitions not required v1; document manual OS recovery and backup. Preserve LUKS2 geometry, keyslots and the enforced BootGuard policy during update and rollback; keep only trusted fallback boot paths. Avoid unsafe downgrade of irreversible DB migrations. No executable downloaded directly by renderer.

## 9. Observability and test strategy

Structured logs with request/session IDs, redaction, capped retention; diagnostics show CPU/RAM, free space, decode path, dropped frames, buffer progress, VPN state, remote events and versions. Unit tests cover schemas, navigation, state transitions, quotas, redaction. Integration tests cover real SQLite, mocked/real lawful torrent fixtures, verified byte ranges and partial data, malformed imports, process failure. E2E TV tests keyboard/remote equivalents, focus restoration, offline states; LAN tests auth/CSRF/privilege. Linux root-only isolation tests run on disposable VM, packet capture on physical NIC during synthetic controlled P2P traffic across boot, tunnel drop, interface deletion, DNS failure, IPv6, worker crash, host network change, firewall reload, reconnect and shutdown. Expected: only allowed encrypted outer VPN traffic for worker; independent host admin traffic identified separately. Test namespace socket escape paths and prohibited host services. No actual torrent traffic until isolation gate passed. Hardware tests cover target screen, audio, SSD, driver, 30-min playback, USB install, real remote button capture/repeats and reboot/recovery. Archive test evidence without secrets.

## 10. References and unresolved decisions

- [R1 WireGuard network namespaces](https://www.wireguard.com/netns/)
- [R2 libtorrent streaming](https://www.libtorrent.org/streaming.html) and [torrent handle API](https://libtorrent.org/reference-Torrent_Handle.html)
- [R3 Ubuntu Autoinstall](https://canonical-subiquity.readthedocs-hosted.com/en/latest/reference/autoinstall-reference.html)
- [R4 Electron security checklist](https://www.electronjs.org/docs/latest/tutorial/security/)
- [R5 mpv manual](https://mpv.io/manual/stable/)
- [R6 Intel VA-API media driver](https://github.com/intel/media-driver)
- [R7 Flirc limitations](https://docs.flirc.io/flirc-usb/Graphical%20User%20Interface/)
- [R8 systemd service documentation](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html)

Open: actual TV/HDMI mode, remote receiver/protocol, network and SSD health, distro libtorrent package API, mpv window/focus integration, exact package versions, VPN provider and tunnel DNS/IPv6 support, signing/key management workflow. Resolve in corresponding ADRs before implementation depends on them.

For the Phase 1-only mock boundary, see [ADR-0011](adr/0011-mock-tv-boundary.md).
The [Phase 0–1 review](PHASE-0-1.md) tracks unresolved architecture and hardware questions.

### Planned appliance extensions

See [Phase 3 appliance provisioning](design/phase-3-appliance.md),
[ADR-0017](adr/0017-content-provider-boundary.md) for the separation of
authorized content discovery, import and transfer, and [ADR-0018](adr/0018-provider-independent-wireguard-import.md)
for vendor-neutral profile import. These are proposed boundaries, not enabled
features or evidence that the Phase 4 isolation gate passed.

The current Phase 2 [local desktop mode](runbooks/local-library.md) is an
opt-in, same-user supervisor path with an approved manifest, SQLite and a
private inherited descriptor. The mock build path cannot invoke it. See
[ADR-0019](adr/0019-local-library-desktop-mode.md) for the trust boundary and
the distinction from Phase 3's proposed cross-account appliance handoff.
