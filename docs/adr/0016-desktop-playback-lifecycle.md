# ADR-0016 — Desktop orchestrates native playback and Core checkpoints

- Status: Proposed (Phase 2 prototype; production wiring pending)
- Date: 2026-12-13
- Owner / reviewer: Nexus owner, pending
- Related requirements: PLAY-01, PLAY-02, BOOT-02
- Follows: [ADR-0013](0013-playback-session-authority.md), [ADR-0014](0014-private-player-bridge.md), [ADR-0015](0015-native-mpv-transport.md)
- Supersedes: none

## Decision

A privileged desktop controller uses one authenticated Core connection per
native player. It asks Core for a lease by opaque media ID, resolves that ID
through a trusted local source resolver, and starts the player with Core's
resume position. The resolver is a prototype injection point, not a renderer
entry point or a production filesystem policy.

The controller serializes periodic samples and terminal reports. Normal stop
pauses before taking its final position; EOF records the verified lease
duration. Native failure abandons the lease by closing the connection, and
loss of Core stops the native child. A failed final report does not claim
success: Core retains the last durable write, which may include the final
position if only its acknowledgment was lost. This prototype terminates on
checkpoint failure instead of trying to recover in place.

No changes are made to the mock TV entry point. Deployment still requires
credential delivery and peer isolation, a real approved source resolver,
window focus handoff, and target validation with an original media fixture.

## Verification

Test against the real local Core socket and SQLite, plus a subprocess
standing in for native mpv. Exercise resume, checkpoint/stop, EOF,
failed writes, failed launch, and reconnect after disconnect.

The [native smoke runbook](../runbooks/native-playback-smoke.md) describes a
separate operator-only probe with an in-memory store and a trusted fixture
root. It does not change the production credential or source policy.
