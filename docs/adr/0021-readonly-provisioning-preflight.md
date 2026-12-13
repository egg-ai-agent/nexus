# ADR-0021 — Read-only provisioning preflight

- Status: Proposed
- Date: 2026-12-13
- Related requirements: INST-01, UPD-01
- Follows: [ADR-0020](0020-offline-release-verifier.md), [Phase 3 design](../design/phase-3-appliance.md)
- Review: Owner pending

## Decision

Keep artifact verification portable and separate from a host preflight.
Preflight runs without elevation, reads the Linux kernel/process architecture
and Ubuntu release metadata, and rejects a known Ubuntu live boot
(`boot=casper`). It checks that the proposed staging directory exists and
reports enough available bytes for the signed input. Neither check attests
physical hardware, target disk identity, spare installation space, or
permission to install.

After verifying the bundle, require the signed dependency lock to enumerate
each shipped archive exactly once. A tightly bounded `dpkg-deb --show` call
compares the actual package name, exact version and Debian architecture with
the lock. Only Ubuntu amd64 hosts may run this step; allow `all` archives
explicitly. Use owner-controlled immutable bundle contents, not a mutable
untrusted delivery location. This lock identifies packaged dependencies;
it does not inspect the installed package database, solve dependencies,
or run maintainer scripts. The command emits an inspection report rather than
an approved install plan.

## Verification

Use signed synthetic bundles and host probes for wrong OS, architecture,
live boot, insufficient space, invalid locks and metadata mismatch. Exercise
the real Debian metadata reader on an Ubuntu CI runner. Effective staging
and rollback, actual dependencies, and physical acceptance remain open.
