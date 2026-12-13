# ADR-0013 — Core owns the local playback session lease

- Status: Proposed (Phase 2 prototype; deployment approval pending)
- Date: 2026-12-13
- Owner / reviewer: Nexus owner, pending
- Acceptance date: Pending
- Related requirements: PLAY-01, PLAY-02, BOOT-02
- Follows: [ADR-0002](0002-electron-native-playback.md), [ADR-0003](0003-service-boundaries.md), [ADR-0012](0012-core-progress-storage.md)
- Supersedes: none

## Decision

Core reserves at most one local playback session. Electron main will own the
native process and focus handoff, not the resume record. A future authenticated
bridge will bind the session to its owning process and supply monotonically
numbered position samples; its command channel and identity checks are out of
scope for this in-process prototype. The UUID correlates events, not callers.

Core resolves an opaque media ID from its registry, returns the saved position
for unfinished playback, and binds writes to that media ID. It accepts only
newer samples from the active session, including seeks back in time. Rejected
samples do not write. Normal stop uses a final ordered sample and only releases
the lease after saving it. A failed write does not consume its sequence. A
trusted player exit or launch failure abandons only its own lease, retaining the
last durable checkpoint. A restarted Core starts with no lease; old IDs cannot
acquire ownership. Completed titles start from zero when played again.

## Alternatives and tradeoffs

Letting the UI or player write progress directly avoids some orchestration but
permits old players to overwrite new sessions. Persisting a lease would add
recovery complexity; instead, the process supervisor must clean up orphan
players and reconcile after Core loss. An authenticated bridge must preserve
terminal event ordering or invoke abandonment on exit.

## Verification

Test exclusivity, retry after failed writes, out-of-order and duplicate samples,
backward seeks, final stop, crash recovery and stale identifiers. Actual mpv,
periodic event cadence, process ownership, socket auth and focus restoration
remain target validation work.
