# ADR-0019 — Opt-in approved local library desktop mode

- Status: Proposed (Phase 2; owner review and physical validation pending)
- Date: 2026-12-13
- Related: LIB-01/02, PLAY-01/02/04, UI-01; follows ADR-0014 and ADR-0016

A user-invoked supervisor loads a bounded trusted library manifest, registers
stable local media IDs in SQLite, starts Core's private socket, and delivers a
bootstrap to Electron main through an inherited descriptor. No secrets are
passed in arguments or exposed to the renderer. The trusted manifest selects
absolute approved roots, relative files, stable IDs and verified durations.
Main rechecks canonical containment before launch; configured directories
must be owner-controlled and not writable by untrusted users. This is not a
filesystem sandbox against hostile concurrent path changes. The installer
will need distinct service identities and a production handoff review.

The sandboxed local renderer sees only labels, opaque IDs, safe playback
status and track metadata. Narrow typed IPC controls playback; mpv retains
its own window, and main refocuses TV on exit. The ordinary demo has no local
IPC. SQLite is scoped to this mode; no URLs, network import, VPN, automatic
scanning, or sidecar discovery. Validate end-to-end with simulated mpv;
monitor hardware decode, geometry and focus separately on target.
