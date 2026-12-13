# ADR-0012 — Prototype SQLite progress storage in Core

- Status: Proposed (local Phase 2 spike; deployment approval pending)
- Date: 2026-12-13
- Owner / reviewer: Nexus owner, pending
- Acceptance date: Pending
- Related requirements: LIB-02, PLAY-02, BOOT-02
- Follows: [ADR-0003](0003-service-boundaries.md), [ADR-0006](0006-storage.md)
- Supersedes: none

## Context

Watch progress must survive service restart independently of the TV UI. The
Phase 1 demo must stay isolated; its in-memory progress and fixture schema
are not a production persistence or IPC contract.

## Decision

Spike the pinned Node LTS built-in SQLite binding in the Core service. Use an
application identifier plus numbered transactional migrations, foreign-key
enforcement, WAL for file-backed databases, and a bounded busy timeout. Only
Core opens the database. The file path is trusted startup configuration,
not accepted from viewers or playback commands.

Use stable opaque media IDs; only register positive media durations expressed
in milliseconds. The same registration is idempotent. Duration changes are
rejected until the library has explicit source replacement semantics. Progress
writes validate time bounds and use a Core-provided completion threshold.
Watched status stays set after subsequent seeks or replays; clearing it would
need a separate explicit operation. The prototype is not reachable from
Electron, a socket or the network.

## Alternatives considered

A native npm SQLite addon adds packaging/ABI complexity. Renderer persistence
would bypass the proposed Core authority and entangle the demo with real state.

## Verification and open decisions

Exercise migration, reopening, incompatible database rejection and validated
progress writes on macOS and in Ubuntu CI. Before deployment, validate the
binding on Ubuntu, backup/restore, checkpoint and disk-full behavior, large
library latency, and playback command ownership and stale-session writes.
