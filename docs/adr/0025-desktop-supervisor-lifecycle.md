# ADR-0025 — Bounded local desktop startup and shutdown

- Status: Proposed (same-user Phase 3 groundwork; not an installed service)
- Date: 2026-12-13
- Related requirements: BOOT-01, BOOT-02, PLAY-02
- Follows: [ADR-0019](0019-local-library-desktop-mode.md)
- Review: Owner pending

## Decision

Keep the inherited supervisor descriptor open for a small bidirectional
protocol. Bootstrap and shutdown requests originate only in the supervisor;
Electron main acknowledges readiness after the sandboxed local-library
renderer loads. No renderer access to the descriptor, secrets or process
lifecycle is added. Bootstrap, acknowledgement and shutdown are bounded.
If the supervisor disappears, the desktop quits instead of running without
Core.

On normal supervisor stop, ask Electron main to close its active player via
the existing controller, preserving the final Core checkpoint where possible.
Do not close the Core socket or DB first. After the grace period, send
SIGTERM and then SIGKILL to the owned desktop child; report escalation or
startup timeout as failure. Last durable checkpoints remain authoritative
after forced exit. Do not auto-restart from this supervisor; a future
graphical service can own bounded restart policy. A service manager must
stop the supervisor first so its grace period is useful.

This only covers the same-user development supervisor. It does not install
systemd units, change boot behavior, accept physical focus/remote input,
or stand in for cross-account appliance identities.

## Verification

Check graceful acknowledgement, no acknowledgement, missing exit and
escalation with actual test subprocesses. Run the existing Electron
local-library smoke through the same handshake. Record physical acceptance
separately; the owner has deferred it, not waived it.
