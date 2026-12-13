# ADR-0014 — Private Core-to-player bridge prototype

- Status: Proposed (Phase 2 prototype; deployment approval pending)
- Date: 2026-12-13
- Owner / reviewer: Nexus owner, pending
- Related requirements: PLAY-01, PLAY-02, BOOT-02
- Follows: [ADR-0002](0002-electron-native-playback.md), [ADR-0003](0003-service-boundaries.md), [ADR-0013](0013-playback-session-authority.md)
- Supersedes: none

## Decision

Use a versioned, authenticated stream over an AF_UNIX filesystem socket.
The prototype creates a random owner-only temporary directory and generates
a 256-bit per-listener token. A single trusted player bridge authenticates
before commands are accepted. The credential is returned only to the trusted
in-process caller, never printed or sent to Electron renderer. Production
must settle process identities, credential delivery, and peer authorization
before enabling cross-account access; this prototype does not do so.

Messages are newline-delimited UTF-8 JSON. Envelopes are strict and bounded;
authentication and incomplete frames have deadlines. One bridge connection
owns the lease it starts. Normal stop uses an ordered final checkpoint;
connection loss abandons the lease and retains the last durable checkpoint.
Responses use safe error codes instead of throwing storage details across
the socket. No paths, shell commands, or arbitrary native player controls
are exposed.

## Tradeoffs

A local socket keeps the storage boundary independent of the UI and supports
lifecycle cleanup. A per-listener credential and restrictive filesystem
permissions permit local testing across macOS and Linux, but are not a
substitute for production user separation. One writer stream avoids ordering
ambiguities; clients must handle response loss and reconnection without
assuming that an acknowledged resume write can be repeated as a new sample.

## Verification

Use real local sockets to test framing, auth, competing clients, stop/resume,
failure retry, disconnect cleanup, and path cleanup. No main/preload wiring,
production provisioning, or target mpv acceptance is provided by this spike.
