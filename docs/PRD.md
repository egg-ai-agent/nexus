# Nexus — Product Requirements Document

**Version:** 0.1 | **Date:** 2026-12-11 | **Status:** Proposed | **Product:** Nexus TV + Nexus OS (working names)

## 1. Product vision

Transform an existing PC into a dedicated, attractive, remote-first home entertainment appliance. The owner develops on a Mac mini M4, builds a Linux x64 release, transfers it via USB and installs it on the PC. The appliance powers on into a polished media home screen, plays local and explicitly authorised peer-to-peer media, and can be maintained remotely without exposing the operating system during normal viewing.

The experience should feel like a consumer streaming device, not a browser, torrent client or desktop. The owner controls their sources and VPN provider. Nexus does not supply unauthorised streaming indexes, copyrighted content, or third-party account credentials.

## 2. Target hardware and assumptions

| Item | Baseline | Evidence / status |
|---|---|---|
| Development | Mac mini M4, macOS ARM64 | Owner's existing hardware |
| Target | Intel Core i5-6500, x86-64, four cores/four threads | Windows About screenshot |
| RAM | 8 GB | Observed; 7.9 GB usable in Windows |
| GPU | Intel HD Graphics 530 expected | Integrated Intel GPU observed; exact label and Linux driver to verify |
| Storage | nominal 256 GB SSD, Windows C: reports 237 GB total, 130 GB free | Observed; Linux usable capacity will differ |
| Current OS | Windows 10 Pro 22H2 | Owner permits replacement after backup and explicit disk confirmation |
| Remote | PDP Solis Media Remote for Xbox, model 049-044 / 4724GAA | Label observed; receiver/protocol compatibility unverified |
| Television | Unknown model, HDMI path, resolution, HDR and audio capabilities | Hardware discovery gate |
| Network | Home LAN; wired Ethernet preferred | Actual adapter, bandwidth and router unknown |
| Installer | USB stick, capacity unknown | Verify before image build |

Design for 1080p SDR first; 4K H.264 and compatible 8-bit HEVC are conditional stretch capabilities. Do not promise 4K HDR, HEVC Main10, AV1 or transcoding performance. No hardware purchases before validation.

## 3. Product goals and success measures

- Power on to an actionable home screen without keyboard/mouse or routine desktop interaction.
- Make remote navigation predictable, quick and visually obvious on a TV at sofa distance.
- Resume local and authorised torrent media with consistent controls and persistent progress.
- Stream compatible media before the full file is downloaded when enough verified data is available.
- Prevent torrent networking outside the configured VPN, including DNS, IPv6, boot and failure paths.
- Keep playback/library usable offline; offer clear recovery rather than a blank screen.
- Install once from USB; update software separately from the base OS.
- Keep the repository maintainable by a single owner using AI-assisted development.

## 4. Personas and journeys

**Viewer:** turns on TV/PC, browses, searches, plays, pauses, seeks, resumes, switches subtitles/audio, exits playback and shuts down using remote. Never handles torrent paths, shell commands or VPN keys.

**Owner/admin:** uses the Mac or local management UI to import authorised sources, match metadata, configure VPN, manage storage, diagnose remote input and install updates. May use SSH with keys for recovery. No default password, public admin port or internet-facing service.

**First installation:** backup Windows → boot verified USB → confirm target disk and irreversible erase → install OS and appliance → establish admin credentials → verify TV/audio/network/remote → configure VPN → import a lawful test source → validate playback → ready. Failed setup must show actionable recovery and not enable torrent traffic.

## 5. Functional requirements

Priority: P0 release-blocking for v1; P1 next release; P2 optional. Requirement IDs are stable and referenced in tests.

| ID | Priority | Requirement / observable acceptance |
|---|---|---|
| BOOT-01 | P0 | Cold boot with an authorised BootGuard USB key launches a full-screen home UI without keyboard or normal desktop intervention. No VPN dependency for local browsing. |
| BOOT-02 | P0 | Crash/reboot recovery restores usable UI and preserves watch history; restart loops stop in recovery mode after authentication. |
| BOOT-03 | P0 | LUKS2 protects all persistent appliance data and swap. The early-boot UI shows a locked-volume screen if no valid USB credential is present, without mounting root or exposing a shell. Valid insertion continues the same boot where supported. |
| BOOT-04 | P0 | Default ignition-only USB authentication, optional controlled shutdown on key removal, and offline emergency recovery with independent backup keys, revocation and rotation. |
| BOOT-05 | P0 | Verified pre-boot chain protects authentication policy; weaker unverified platforms are development-only. Installations generate unique credentials locally, never in delivered boot or CI artifacts. FIDO2 is an investigation, not a v1 release dependency. |
| UI-01 | P0 | Home, Library, Movies, Series, Search, Settings and playback views have consistent TV navigation, back behavior and focus restoration. |
| UI-02 | P0 | Every normal viewing action works via directional/select/back/media inputs; on-screen keyboard supports text entry. |
| UI-03 | P0 | Loading, empty, offline, error, no-source, buffering and VPN-blocked states are explicit, recoverable and accessible. |
| UI-04 | P0 | Home includes continue watching, recently added and library collections; detail screen shows artwork, synopsis, duration, quality and play/resume. |
| LIB-01 | P0 | Admin adds approved local folders and manually supplied magnet/.torrent sources; no executable content imported. |
| LIB-02 | P0 | Library supports movie/series/episode hierarchy, manual metadata corrections, search and filters; local files accessible offline. |
| LIB-03 | P1 | Optional metadata provider integration, cached artwork and attribution; no API token baked into UI. |
| PLAY-01 | P0 | Play reference 1080p H.264 media with audio/subtitle selection, pause, stop, seek, volume and fullscreen. |
| PLAY-02 | P0 | Resume position persisted periodically and at stop; near-complete items marked watched using configurable threshold. |
| PLAY-03 | P0 | Supported torrent media begins when enough verified data is available; seeks request required data, show buffering and recover or time out clearly. |
| PLAY-04 | P0 | Detect incompatible codecs/containers; warn or reject rather than silently triggering heavy transcoding. |
| PLAY-05 | P1 | Next episode countdown with cancel; optional compatible 4K playback following hardware tests. |
| SRC-01 | P0 | Import requires explicit confirmation of distribution rights; sources added only by admin; no bundled scraping/index discovery. |
| SRC-02 | P0 | Select media file in multi-file torrent, validate paths and enforce resource limits. Show peer availability, progress and failures to admin. |
| SRC-03 | P0 | Clearly explain BitTorrent may upload data to peers. Show configurable transfer limits and stop policy; obey source requirements and owner permissions. |
| VPN-01 | P0 | Import provider WireGuard configuration through privileged, validated setup. Secrets never exposed to renderer, logs or release media. |
| VPN-02 | P0 | Torrent worker cannot send traffic via ordinary WAN, including DNS/IPv6, if VPN is missing, disconnected or restarting. Verify with packet capture. |
| VPN-03 | P0 | UI differentiates unconfigured, connecting, verified, degraded and blocked; protected playback waits/rebuffers or stops when required. Local media remains usable. |
| CACHE-01 | P0 | Configurable disk cap and free-space reserve; eviction never deletes active/pinned or unmanaged files. |
| CACHE-02 | P0 | Admin can pin, unpin, delete with confirmation, and see storage use. Interrupted transfers recover or clean safely. |
| REM-01 | P0 | Keyboard/HID input and configurable logical actions. Verify exact PDP remote with a compatible receiver before claiming support. |
| REM-02 | P0 | Fallback local-network phone remote or inexpensive confirmed-compatible HID remote; actual sofa input must pass before appliance release. |
| ADM-01 | P0 | Authenticated LAN admin settings, source management, VPN status, storage, logs and device diagnostics; loopback-only before pairing. |
| ADM-02 | P0 | Admin can reboot, shut down and initiate verified update through narrow authorised actions. Viewer cannot change privileged configuration. |
| INST-01 | P0 | Verified amd64 release transferable by USB; documented manual encrypted installation first, explicit disk approval, BootGuard enrollment, repeatable provisioner and offline recovery. |
| INST-02 | P1 | Custom bootable ISO with interactive disk selection/erase confirmation, recovery instructions and first-run setup. |
| UPD-01 | P0 | Versioned verified release packages, backups, safe update failure/rollback preserving BootGuard and encryption, and no updates during playback unless explicitly approved. |
| WEB-01 | P1 | Responsive authenticated library browsing, optional direct-play LAN media streaming and synced progress. No public exposure by default. |
| WEB-02 | P2 | Multi-user profiles, remote access via separately approved private networking and additional client devices. |

## 6. TV experience and design direction

Use a restrained cinematic dark design, generous spacing, large typography, high contrast and predictable focus rings. Original visual identity; no copied streaming-service branding. Scale relative to viewport, test on real 1080p TV, handle overscan and reduced motion. Use a single focused item at all times, logical row/column navigation, back-stack restoration, lazy artwork, skeleton loaders and artwork placeholders. No hover-only actions. No persistent cursor in viewer mode. Player HUD uses the same visual language as browsing and hides after inactivity, but remains accessible via remote.

Suggested information architecture: Home → shelves; Movies/Series → filter + grid; Search → on-screen keyboard + results; Library → local/imported items; Detail → play/resume, episodes and metadata; Player → transport/audio/subtitles; Settings → viewer preferences and pairing, privileged configuration through admin portal.

Input mapping (proposed, subject to actual receiver output): arrows = movement; OK/A = select; Back/B = back; X = search; Y = watchlist (P1); menu = context; play/pause, stop, seek and volume = playback. Xbox button = home only if received safely; power button behavior and wake from sleep must be separately validated. Keyboard equivalents and repeat/debounce configurable. Do not assume Bluetooth pairing or that Flirc supports this model.

## 7. Non-functional targets

These are initial engineering targets, not measurements. Test on the actual PC, TV and a controlled network. Report measured results and exceptions.

| Metric | v1 target / test |
|---|---|
| Cold boot | ≤45 s to usable UI in 9/10 trials, measured from power-on with a valid preinserted USB key; report firmware and unlock impact |
| Focus response | p95 ≤100 ms from delivered input to visible focus change, 100 interactions |
| Local play start | ≤3 s p95 over 20 starts of reference files from SSD |
| Torrent start | ≤15 s median on controlled seeded fixture with sufficient throughput; no promise on public peers |
| Playback | 1080p H.264 reference, 30 min, no visible stutter; <0.1% dropped frames excluding deliberate seeks/startup |
| Memory | appliance processes collectively ≤2.5 GiB typical while playing reference 1080p; host retains ≥1 GiB available; measure PSS |
| UI recovery | usable UI ≤15 s after process kill when dependencies healthy; bounded restart attempts |
| Privacy | zero direct torrent-origin traffic on physical NIC in fail-closed tests; no secret leakage in logs or support export |
| Offline | local browse/play/resume after internet disconnect and reboot |
| Accessibility | visible focus, contrast, text scaling, reduced motion, keyboard navigation |

## 8. Scope boundaries

Not a new kernel, general-purpose desktop, commercial streaming service, DRM bypass tool, automatic public torrent index, live IPTV platform, high-end transcoding farm, or public remote-access server. Netflix/other DRM services, trailers and provider integrations are not required. No arbitrary plugins or remote code in v1. No 4K HDR guarantee. No automatic disk wipe without local confirmation. No subscriptions bundled. No claimed security until verified on target.

## 9. Release acceptance

All P0 requirements pass or are explicitly waived by owner, except VPN fail-closed, credential handling, disk erase protection, BootGuard (BOOT-03–05) and privilege isolation which cannot be waived for release. Hardware report records TV modes, GPU decode profiles, SSD capacity/health, networking and remote results. Real authorised fixture playback passes. Recovery and rollback proven, package checksums/signatures verified, backup/restore documented, outstanding P1/P2 tracked. Publish results with commit hash, test environment and known issues. BootGuard requires the [VM acceptance matrix](runbooks/bootguard-vm-acceptance.md) and repeat verification on physical target firmware and USB hardware, including locked boot after interrupted updates and rollback.

## 10. Proposed integration scope

Manual magnet and torrent-file imports remain the v1 baseline of LIB-01.
Authorized Torznab/Prowlarr discovery and cloud providers are optional
extensions, not prerequisites for local playback or permission to distribute
a result. See [ADR-0017](adr/0017-content-provider-boundary.md). Provider
selection does not change VPN-02: NordVPN is a potential WireGuard profile
source, not a required account and not a substitute for OS isolation
([ADR-0018](adr/0018-provider-independent-wireguard-import.md)).
