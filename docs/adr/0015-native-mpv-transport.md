# ADR-0015 — Main-owned native mpv transport

- Status: Proposed (Phase 2 prototype; target verification pending)
- Date: 2026-12-13
- Owner / reviewer: Nexus owner, pending
- Related requirements: PLAY-01, PLAY-02, PLAY-04, UI-01
- Follows: [ADR-0002](0002-electron-native-playback.md), [ADR-0013](0013-playback-session-authority.md), [ADR-0014](0014-private-player-bridge.md)
- Supersedes: none

## Decision

The future Electron main process owns an mpv child. Launch it without a
shell, using a trusted absolute executable path and the fixed argument set.
Use a duplex inherited descriptor (fd 3) with mpv's `--input-ipc-client`;
do not create a filesystem listener for mpv's unauthenticated raw command
protocol. The adapter starts paused and waits for `file-loaded`, correlates
bounded JSON replies, exposes typed transport and track controls, and retires
the child on EOF, explicit stop, or transport failure. Shutdown escalates only
against its own child with bounded waits.

This spike accepts only trusted, approved local MP4/MKV fixtures; it disables
automatic config, scripts, referenced files and external sidecars. Those
options are defense in depth, not a network or file-access sandbox. Production
must provide source authorization, process containment and focus handoff
before allowing untrusted media. No renderer IPC, credentials, persistence,
or socket supervisor is introduced by this adapter.

## Alternatives and tradeoffs

A named raw mpv socket would require filesystem cleanup and would create a
separate command endpoint. Inherited IPC dies with the parent descriptor,
but descriptor inheritance and native behavior must be verified on the
supported Electron, mpv and OS versions.

## Verification

Run an executable protocol double over a real inherited descriptor to
exercise readiness, commands, request correlation, EOF, failed loads and
process teardown. Verify the actual Ubuntu mpv version, 1080p decode,
embedded audio/subtitles, seek/resume and Xorg focus handoff on the PC.
The mock TV entry point is intentionally unchanged.

## References

- [mpv JSON IPC](https://mpv.io/manual/stable/#json-ipc)
- [mpv v0.37 option reference](https://github.com/mpv-player/mpv/blob/v0.37.0/DOCS/man/options.rst)
