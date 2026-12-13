# ADR-0023 — Copy and verify releases before staging publication

- Status: Proposed (development staging utility; installation still pending)
- Date: 2026-12-13
- Related requirements: INST-01, UPD-01
- Follows: [ADR-0020](0020-offline-release-verifier.md) and [ADR-0022](0022-offline-apt-simulation.md)
- Review: Owner pending

## Decision

Use an explicitly supplied, existing owner-only staging store, separate from
the delivery bundle. Verify the delivery signature before selecting files,
copy only the signed inventory and metadata to a private scratch directory
within that store, and reverify the copied bundle. Require the staged manifest
digest to match the originally verified one even when a different signed
bundle uses the same version. Publish as a versioned directory using an
atomic rename. Use an exclusive per-version lock; do not replace an existing
version. Reapplying the same verified version is idempotent. Different bytes
at the same version, a damaged existing staged copy, and concurrent requests
while a lock is held fail closed.

The owner controls the store and its ancestors, and must keep published
directories immutable by convention. The tool does not make a directory
kernel-immutable or create an active pointer, extract artifacts, run apt,
touch system paths, or authorize installation. Verify the staged directory
again before any future privileged use. If interrupted, a stale lock or
scratch directory is not a published release and is never reaped automatically.

## Verification

Use synthetic signed bundles. Test independent staged bytes, identical
reapply, same-version conflicts, corrupted existing copies, concurrent
staging, rejected unsafe roots, and cleanup on a failed copy/publication.
Installation and rollback rehearsal in a disposable VM remain pending.
