# ADR-0030 — Offline rollback rehearsal with real viewer packages

- Status: Proposed (disposable CI rehearsal only)
- Related requirements: INST-01, UPD-01
- Follows: [ADR-0024](0024-sqlite-rollback-snapshots.md) and [ADR-0029](0029-offline-viewer-dependency-rehearsal.md)

Use two versioned builds of the actual viewer package on the same Ubuntu
base and dependency set. Keep the newer archive separate from the release
inventory, which must contain only one version per package. In the
network-disabled verification container, checkpoint playback progress,
upgrade using the candidate archive, write a new playback position, and
downgrade explicitly to the original local archive. Compare installed
package identities before and after each change. Use the restored
package's snapshot reader to recover the original position at a new path;
verify the newer live database was not overwritten.

Both builds use the same application source. This tests real package
replacement and recovery from a compatible snapshot, not incompatible
schema migration, automatic health-triggered rollback, a graphical
session, or changes to production services or the host package database.
