# ADR-0022 — Offline APT simulation before provisioning

- Status: Proposed (read-only appliance development utility)
- Date: 2026-12-13
- Related requirements: INST-01, UPD-01
- Follows: [ADR-0020](0020-offline-release-verifier.md), [ADR-0021](0021-readonly-provisioning-preflight.md)
- Review: Owner pending

## Decision

After host and signed archive preflight, run Debian dependency resolution
through APT in simulation mode. Copy a bounded snapshot of the installed
package status into a private temporary directory. Isolate APT's config,
package lists, sources, cache, and logs from system paths. Use only the
verified local archive paths, disable downloads and removals, and reject
proposed install/configure operations outside the exact signed name and
version allowlist. Emit the plan with installation authorization set to
false. Report replacement and its prior version separately from a fresh
install.

Preflight and simulation use owner-controlled immutable staged inputs.
Simulation does not run scripts, stage artifact bytes, write the real
package database, or prove the install will succeed. Snapshot drift,
service activation, offline dependency completeness at deployment,
installed footprint, recovery and rollback must still be validated in a
disposable amd64 VM before operating on any real target.

## Verification

Test strict plan interpretation and signed archive allowlisting. In Linux
CI, build synthetic Debian archives with no scripts and simulate a missing
dependency and then a complete bundle against an empty package-status
snapshot. Check that the original snapshot is unchanged.
