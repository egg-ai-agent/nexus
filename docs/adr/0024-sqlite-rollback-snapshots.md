# ADR-0024 — Consistent SQLite rollback snapshots

- Status: Proposed (development utility; not automated appliance rollback)
- Date: 2026-12-13
- Related requirements: BOOT-02, UPD-01
- Follows: [ADR-0010](0010-updates-recovery.md), [ADR-0012](0012-core-progress-storage.md),
  and [ADR-0023](0023-verified-release-staging.md)
- Review: Owner pending

## Decision

Copy Core state with the SQLite online backup API rather than copying a live
database file: committed WAL pages must be included. Check the existing
Nexus application ID and compatible schema, verify the copied database, and
make it self-contained without journal sidecars. Publish a private file into
an owner-only directory with a no-replace operation after validation. The
same operation can prepare a recovery copy from an independently trusted
archive at a new, unused path; it never overwrites a running database or
feeds a recovery copy into a live service.

Use trusted, owner-controlled paths. Quiesce writes for a known update
checkpoint; a backup while the service is active is consistent but is not
an assertion that no later writes occurred. This utility protects playback
state only. It does not back up provider keys, authenticate archives, stop
the viewer, switch the active release, or authorize package installation.

## Verification

Test a committed position still in WAL, recovery from an archive, conflicting
destination or sidecars, and invalid/unsupported state. Rehearse a data-only
package update and rollback in a disposable Linux installation root, with a
simulated health failure and restoration to a fresh database path. Production
activation, real packages, crash/power loss, and owner recovery remain open.
