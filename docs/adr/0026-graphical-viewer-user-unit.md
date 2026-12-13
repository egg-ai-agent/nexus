# ADR-0026 — Render a graphical viewer user unit for rehearsal

- Status: Proposed (no systemd installation or physical acceptance)
- Date: 2026-12-13
- Related requirements: BOOT-01, BOOT-02, PLAY-02
- Follows: [ADR-0001](0001-linux-appliance.md), [ADR-0019](0019-local-library-desktop-mode.md),
  and [ADR-0025](0025-desktop-supervisor-lifecycle.md)
- Review: Owner pending

## Decision

Provide a deterministic, stdout-only renderer for a systemd **user** unit
that starts the existing same-user local supervisor via an absolute Node
executable and compiled entry point. Treat configured paths as literal
arguments; do not use a shell or embed credentials. Bind the unit to the
graphical session lifetime, wait for graphical-session environment
preparation, and require DISPLAY. Do not enable user linger or pull in a
network target.

Use an execution-start service with bounded restarts. This unit does not
interpret process start as application readiness; the supervisor still
checks the real Electron acknowledgement and fails if it never arrives.
Use mixed termination so the supervisor gets SIGTERM first, with a service
timeout longer than its child cleanup budget. Core remains available for
the final checkpoint during graceful shutdown. After the timeout the user
manager may clean up the unit's entire cgroup.

Do not install, enable, or run the generated unit on a development machine.
Use the rehearsal runbook in a disposable Ubuntu VM. The production
cross-account Core service and Xorg session integration remain separate
decisions. Keep Electron sandbox configuration intact.

## Verification

Check deterministic rendering, literal path quoting, injection rejection,
ordering, and shutdown/restart policy. Verify generated syntax with the
installed Ubuntu systemd analyzer. A dedicated disposable Ubuntu CI job
links fixture-only unit and target files at runtime to check the DISPLAY
condition, session stop, supervisor grace, and restart rate limit under an
actual user manager. It does not enable linger or install a production
unit. Real graphical-session activation and physical acceptance remain
pending; the CI target and desktop are synthetic.
